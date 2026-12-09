export function paiseField({ min = 0, max = 1_000_000_000, required = false, defaultValue } = {}) {
  const def = {
    type: Number,
    min,
    max,
    required,
    validate: {
      validator: (v) => v === undefined || v === null || Number.isSafeInteger(v),
      message: '{PATH} must be integer paise',
    },
  };
  if (defaultValue !== undefined) {
    def.default = defaultValue;
  }
  return def;
}
