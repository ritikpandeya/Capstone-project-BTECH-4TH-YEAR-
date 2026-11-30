// Money is stored as integer paise to avoid floating-point errors.
export const toPaise = (rupees) => Math.round(Number(rupees) * 100);
export const fromPaise = (paise) => Math.round(Number(paise)) / 100;
