import bcrypt from "bcrypt";
import { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { User } from "../models/User.js";
import { AppError } from "../utils/errors.js";
import { signAuthToken } from "../utils/jwt.js";

const BCRYPT_SALT_ROUNDS = 10;

const signupSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  email: z.string().trim().toLowerCase().email("Valid email is required"),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

export const signup = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    if (!env.JWT_SECRET) {
      throw new AppError(500, "JWT_SECRET is not configured on the server.");
    }

    const { name, email, password } = signupSchema.parse(req.body);

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      throw new AppError(409, "An account with this email already exists");
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

    // Role is always forced to "fan" server-side to prevent privilege escalation
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: "fan",
    });

    const userPayload = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
    };

    const token = signAuthToken({
      userId: userPayload.id,
      name: userPayload.name,
      email: userPayload.email,
      role: userPayload.role,
    });

    res.status(201).json({
      token,
      user: userPayload,
    });
  } catch (err) {
    next(err);
  }
};

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user) {
      throw new AppError(401, "Invalid email or password");
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      throw new AppError(401, "Invalid email or password");
    }

    const userPayload = {
      id: user._id.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
    };

    const token = signAuthToken({
      userId: userPayload.id,
      name: userPayload.name,
      email: userPayload.email,
      role: userPayload.role,
    });

    res.status(200).json({
      token,
      user: userPayload,
    });
  } catch (err) {
    next(err);
  }
};

export const getMe = (req: Request, res: Response): void => {
  res.status(200).json({
    user: req.user,
  });
};
