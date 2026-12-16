import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ApiError, timeout, unavailable } from "../errors";

const DB_DOWN = "The database is not answering. Try again in a moment.";
const DB_BUSY = "The database is busy. Try again in a moment.";

/** Postgres failures become fast 503/504 answers that name the database (Floor 0). */
function fromDbError(err: unknown): ApiError | null {
  if (!(err instanceof Error)) return null;
  const code = (err as Error & { code?: unknown }).code;
  if (code === "57014") return timeout("db"); // statement_timeout
  if (code === "55P03" || code === "40P01" || code === "40001") return unavailable(DB_BUSY, "db"); // lock wait, deadlock, serialization
  if (typeof code === "string" && /^(08|57P0)/.test(code)) return unavailable(DB_DOWN, "db"); // connection lost, server shutting down
  // shortcut: assumes Postgres is the only client whose socket errors reach here (the AI client wraps its own); wrap any new network client at its boundary.
  if (code === "ECONNREFUSED" || code === "ECONNRESET" || code === "ETIMEDOUT" || code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return unavailable(DB_DOWN, "db");
  }
  if (/timeout exceeded when trying to connect|Connection terminated/i.test(err.message)) {
    return unavailable(DB_DOWN, "db");
  }
  return null;
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new ApiError(404, "NOT_FOUND", `No route for ${req.method} ${req.path}`));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ApiError) {
    res.status(err.status).json(err.toBody());
    return;
  }

  if (err instanceof ZodError) {
    const body = new ApiError(
      400,
      "VALIDATION_ERROR",
      "Request validation failed",
      err.issues,
    );
    res.status(body.status).json(body.toBody());
    return;
  }

  const dbError = fromDbError(err);
  if (dbError) {
    console.error("[api] database error", (err as Error).message);
    res.status(dbError.status).json(dbError.toBody());
    return;
  }

  console.error("[api] unhandled error", err);
  const body = new ApiError(500, "INTERNAL_ERROR", "Unexpected server error");
  res.status(500).json(body.toBody());
}
