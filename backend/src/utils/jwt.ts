import jwt, { SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";
import { UserRole } from "../models/User.js";
import { AppError } from "./errors.js";

export interface AuthTokenPayload {
  userId: string;
  name: string;
  email: string;
  role: UserRole;
}

const getJwtSecret = (): string => {
  if (!env.JWT_SECRET) {
    throw new AppError(
      500,
      "JWT_SECRET is not configured on the server."
    );
  }
  return env.JWT_SECRET;
};

export const signAuthToken = (payload: AuthTokenPayload): string => {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  };

  return jwt.sign(payload, getJwtSecret(), options);
};

export const verifyAuthToken = (token: string): AuthTokenPayload => {
  try {
    const decoded = jwt.verify(token, getJwtSecret());

    if (
      typeof decoded !== "object" ||
      decoded === null ||
      typeof decoded.userId !== "string" ||
      typeof decoded.email !== "string" ||
      typeof decoded.name !== "string" ||
      (decoded.role !== "fan" && decoded.role !== "admin")
    ) {
      throw new AppError(401, "Invalid authentication token payload");
    }

    return {
      userId: decoded.userId,
      name: decoded.name,
      email: decoded.email,
      role: decoded.role,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(401, "Invalid or expired authentication token");
  }
};
