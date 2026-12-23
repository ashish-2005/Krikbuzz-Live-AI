import mongoose, { Document, Schema, Types } from "mongoose";
import { UserRole } from "./User.js";

export interface IChatMessage extends Document {
  matchId: string;
  userId: Types.ObjectId;
  userName: string;
  userRole: UserRole;
  text: string;
  createdAt: Date;
}

const chatMessageSchema = new Schema<IChatMessage>(
  {
    matchId: { type: String, required: true, lowercase: true, trim: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, required: true, trim: true },
    userRole: { type: String, enum: ["fan", "admin"], required: true },
    text: { type: String, required: true, trim: true, maxlength: 500 },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

export const ChatMessage = mongoose.model<IChatMessage>(
  "ChatMessage",
  chatMessageSchema
);
