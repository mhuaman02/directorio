const MAX_AVATAR_SIZE_BYTES = 1024 * 1024;
const MAX_MULTIPART_SIZE_BYTES = MAX_AVATAR_SIZE_BYTES + (128 * 1024);

const allowedAvatarMimeTypes = new Set([
  'image/gif',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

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
  const body = {};
  const positions = [];
  let position = buffer.indexOf(delimiter);

  while (position !== -1) {
    positions.push(position);
    position = buffer.indexOf(delimiter, position + delimiter.length);
  }

  const parsed = { body };

  for (let i = 0; i < positions.length - 1; i += 1) {
    const rawPart = trimCrlf(buffer.slice(positions[i] + delimiter.length, positions[i + 1]));
    if (!rawPart.length || rawPart[0] === 45) continue;

    const headerEnd = rawPart.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd === -1) continue;

    const headers = parseHeaders(rawPart.slice(0, headerEnd));
    const content = rawPart.slice(headerEnd + 4);
    const disposition = parseContentDisposition(headers['content-disposition'] || '');

    if (!disposition.name) continue;

    if (disposition.filename) {
      if (disposition.name !== 'avatar' || content.length === 0) continue;

      const mimeType = (headers['content-type'] || '').toLowerCase();

      if (!allowedAvatarMimeTypes.has(mimeType)) {
        parsed.avatarError = 'La foto debe ser una imagen PNG, JPG, GIF o WebP.';
        continue;
      }

      if (content.length > MAX_AVATAR_SIZE_BYTES) {
        parsed.avatarError = 'La foto no debe superar 1 MB.';
        continue;
      }

      parsed.avatar = {
        data: content,
        filename: disposition.filename,
        mimeType,
      };
    } else {
      body[disposition.name] = content.toString('utf8');
    }
  }

  return parsed;
}

function avatarUpload(req, res, next) {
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
    if (total > MAX_MULTIPART_SIZE_BYTES) {
      done = true;
      res.status(413).send('La foto no debe superar 1 MB.');
      req.destroy();
      return;
    }

    chunks.push(chunk);
  });

  req.on('end', () => {
    if (done) return;

    try {
      const parsed = parseMultipart(Buffer.concat(chunks), boundary);
      req.body = parsed.body;
      req.avatar = parsed.avatar || null;
      req.avatarError = parsed.avatarError || null;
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
  MAX_AVATAR_SIZE_BYTES,
  avatarUpload,
};
