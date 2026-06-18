const MAX_CSV_SIZE_BYTES = 2 * 1024 * 1024;

function trimCrlf(buffer) {
  let start = 0;
  let end = buffer.length;

  if (buffer[start] === 13 && buffer[start + 1] === 10) {
    start += 2;
  }

  if (buffer[end - 2] === 13 && buffer[end - 1] === 10) {
    end -= 2;
  }

  return buffer.slice(start, end);
}

function parseContentDisposition(value) {
  return {
    name: value.match(/\bname="([^"]*)"/)?.[1] || '',
    filename: value.match(/\bfilename="([^"]*)"/)?.[1] || '',
  };
}

function parseHeaders(buffer) {
  return buffer
    .toString('latin1')
    .split('\r\n')
    .reduce((headers, line) => {
      const separator = line.indexOf(':');
      if (separator === -1) return headers;

      const key = line.slice(0, separator).trim().toLowerCase();
      headers[key] = line.slice(separator + 1).trim();
      return headers;
    }, {});
}

function parseMultipart(buffer, boundary) {
  const delimiter = Buffer.from(`--${boundary}`);
  const positions = [];
  let position = buffer.indexOf(delimiter);

  while (position !== -1) {
    positions.push(position);
    position = buffer.indexOf(delimiter, position + delimiter.length);
  }

  for (let i = 0; i < positions.length - 1; i += 1) {
    const rawPart = trimCrlf(buffer.slice(positions[i] + delimiter.length, positions[i + 1]));
    if (!rawPart.length || rawPart[0] === 45) continue;

    const headerEnd = rawPart.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd === -1) continue;

    const headers = parseHeaders(rawPart.slice(0, headerEnd));
    const content = rawPart.slice(headerEnd + 4);
    const disposition = parseContentDisposition(headers['content-disposition'] || '');

    if (disposition.name !== 'csv_file' || !disposition.filename || content.length === 0) {
      continue;
    }

    return {
      filename: disposition.filename,
      text: content.toString('utf8'),
    };
  }

  return null;
}

function csvUpload(req, res, next) {
  const contentType = req.headers['content-type'] || '';
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[1]
    || contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.[2];

  if (!contentType.toLowerCase().startsWith('multipart/form-data') || !boundary) {
    return next();
  }

  const chunks = [];
  let total = 0;
  let done = false;

  req.on('data', (chunk) => {
    if (done) return;

    total += chunk.length;
    if (total > MAX_CSV_SIZE_BYTES) {
      done = true;
      res.status(413).send('El archivo CSV no debe superar 2 MB.');
      req.destroy();
      return;
    }

    chunks.push(chunk);
  });

  req.on('end', () => {
    if (done) return;

    try {
      req.csvFile = parseMultipart(Buffer.concat(chunks), boundary);
      next();
    } catch (error) {
      next(error);
    }
  });

  req.on('error', (error) => {
    if (!done) next(error);
  });
}

module.exports = {
  csvUpload,
};
