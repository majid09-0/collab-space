import mongoose from 'mongoose';
const { Schema, model } = mongoose;

export const User = model('User', new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true }, // bcrypt hash, never plain text
}, { timestamps: true }));

export const Workspace = model('Workspace', new Schema({
  name: { type: String, required: true, trim: true },
  code: { type: String, required: true, unique: true }, // invite code
  owner: { type: Schema.Types.ObjectId, ref: 'User' },  // the admin
  members: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  notes: { type: String, default: '' },                 // the shared notes page
}, { timestamps: true }));

export const Task = model('Task', new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', index: true },
  text: { type: String, required: true },
  status: { type: String, enum: ['todo', 'doing', 'done'], default: 'todo' },
  assignee: { type: String, default: '' }, // member name, empty = anyone
  createdBy: String,
}, { timestamps: true }));

export const Message = model('Message', new Schema({
  workspace: { type: Schema.Types.ObjectId, ref: 'Workspace', index: true },
  name: String,
  text: String,
  isAi: { type: Boolean, default: false },
}, { timestamps: true }));
