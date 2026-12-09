import mongoose from 'mongoose';

export async function countDbOps(fn) {
  let ops = 0;
  const prevDebug = mongoose.get('debug');
  mongoose.set('debug', () => {
    ops += 1;
  });
  try {
    const result = await fn();
    return { ops, result };
  } finally {
    mongoose.set('debug', prevDebug);
  }
}
