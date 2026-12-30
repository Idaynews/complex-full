import type { Response } from 'express';
import { logStructured } from '../logger.ts';

export class AppError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.name = 'AppError';
  }
}

export function handleControllerError(
  res: Response,
  err: unknown,
  fallbackMessage: string,
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  logStructured('error', 'api.unhandled_controller_error', {
    fallbackMessage,
    error: err,
  });
  res.status(500).json({ error: fallbackMessage });
}
