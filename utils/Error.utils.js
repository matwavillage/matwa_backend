export const ThrowError = (response, statusCode, msg) => {
  return response.status(statusCode ?? 500).json({
    success: false,
    message: msg ?? "Internal Server Error",
    data: null,
  });
};
