function onlyDigits(value) {
  return typeof value === 'string' && /^\d+$/.test(value);
}

function hasValidProvince(number) {
  const province = Number(number.slice(0, 2));
  return (province >= 1 && province <= 24) || province === 30;
}

function validateMod10(number) {
  const coefficients = [2, 1, 2, 1, 2, 1, 2, 1, 2];
  const sum = coefficients.reduce((total, coefficient, index) => {
    const product = Number(number[index]) * coefficient;
    return total + (product >= 10 ? product - 9 : product);
  }, 0);
  const checkDigit = (10 - (sum % 10)) % 10;

  return checkDigit === Number(number[9]);
}

function validateMod11(number, coefficients, checkDigitIndex) {
  const sum = coefficients.reduce((total, coefficient, index) => {
    return total + (Number(number[index]) * coefficient);
  }, 0);
  const remainder = sum % 11;
  const checkDigit = remainder === 0 ? 0 : 11 - remainder;

  return checkDigit !== 10 && checkDigit === Number(number[checkDigitIndex]);
}

function hasValidEstablishment(number) {
  return Number(number.slice(10, 13)) >= 1;
}

function validateCedula(number) {
  if (!onlyDigits(number) || number.length !== 10) return false;
  if (!hasValidProvince(number)) return false;
  if (Number(number[2]) > 5) return false;

  return validateMod10(number);
}

function validateRuc(number) {
  if (!onlyDigits(number) || number.length !== 13) return false;
  if (!hasValidProvince(number)) return false;
  if (!hasValidEstablishment(number)) return false;

  const thirdDigit = Number(number[2]);

  if (thirdDigit <= 5) {
    return validateCedula(number.slice(0, 10));
  }

  if (thirdDigit === 6) {
    return validateMod11(number, [3, 2, 7, 6, 5, 4, 3, 2], 8);
  }

  if (thirdDigit === 9) {
    return validateMod11(number, [4, 3, 2, 7, 6, 5, 4, 3, 2], 9);
  }

  return false;
}

function validateIdentification(number) {
  return validateCedula(number) || validateRuc(number);
}

module.exports = {
  validateCedula,
  validateRuc,
  validateIdentification,
};
