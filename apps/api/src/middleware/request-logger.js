export function requestLogger(req, res, next) {
  const startedAt = performance.now();

  res.on("finish", () => {
    const durationMs = (performance.now() - startedAt).toFixed(1);
    const timestamp = new Date().toISOString();
    console.info(
      `[${timestamp}] ${req.method} ${req.originalUrl} ${res.statusCode} ${durationMs}ms`
    );
  });

  next();
}
