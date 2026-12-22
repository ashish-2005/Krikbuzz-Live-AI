import { Request, Response } from "express";

export const getHealth = (
  req: Request,
  res: Response
): void => {
  res.status(200).json({
    success: true,
    message: "Krikbuzz Live AI backend is running",
    data: {
      status: "healthy",
      service: "Krikbuzz Live AI API",
      environment: process.env.NODE_ENV || "development",
      timestamp: new Date().toISOString(),
      uptime: Number(process.uptime().toFixed(2)),
    },
  });
};