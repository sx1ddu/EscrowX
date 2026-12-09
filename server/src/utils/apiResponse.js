export const successResponse = (res, statusCode = 200, message = 'success', data = {}, meta) => {
  const body = { success: true, message, data };
  if (meta !== undefined) body.meta = meta;
  return res.status(statusCode).json(body);
};

export const errorResponse = (
  res,
  statusCode = 500,
  message = 'Something went wrong',
  code = 'INTERNAL_SERVER_ERROR',
  details,
  requestId
) => {
  const error = { code };
  if (details !== undefined) error.details = details;
  if (requestId !== undefined) error.requestId = requestId;
  return res.status(statusCode).json({
    success: false,
    message,
    error,
  });
};
