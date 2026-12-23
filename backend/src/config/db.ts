import mongoose from "mongoose";
import { env } from "./env.js";

let isConnecting = false;

export const connectDatabase = async (uri?: string): Promise<typeof mongoose> => {
  const mongoUri = uri ?? env.MONGODB_URI;

  if (!mongoUri || mongoUri.trim() === "") {
    throw new Error(
      "MONGODB_URI is not configured. Add it to backend/.env before starting with database support."
    );
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (isConnecting) {
    return mongoose.connection.asPromise().then(() => mongoose);
  }

  isConnecting = true;
  try {
    mongoose.set("strictQuery", true);

    await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10000,
    });

    console.log(`MongoDB connected: ${mongoose.connection.name}`);
    return mongoose;
  } finally {
    isConnecting = false;
  }
};

export const disconnectDatabase = async (): Promise<void> => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    console.log("MongoDB disconnected.");
  }
};
