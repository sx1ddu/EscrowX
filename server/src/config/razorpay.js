import Razorpay from 'razorpay';

let instance = null;

/**
 * Lazy Razorpay client accessor (production domain services should use razorpayGateway.js).
 */
export function getRazorpayClient() {
  if (!instance) {
    instance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID || '',
      key_secret: process.env.RAZORPAY_KEY_SECRET || '',
    });
  }
  return instance;
}

export default getRazorpayClient;
