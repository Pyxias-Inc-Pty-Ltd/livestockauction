import { Schema, Document, model } from 'mongoose';
import { EModels } from '../globals';

export enum EGabsRefundRequestStatus {
  OPEN = 'OPEN',
  COMPLETED = 'COMPLETED',
}

/**
 * Record of a refund that could not be issued through PayGate because the original
 * payment had already been batched/posted to GABS. Admins track it to completion
 * outside the platform (Accountant General process).
 */
export interface IGabsRefundRequest extends Document {
  transactionId: Schema.Types.ObjectId;
  auctionId: Schema.Types.ObjectId;
  itemId: Schema.Types.ObjectId;
  buyerId: Schema.Types.ObjectId;
  amount: number;
  currency: string;
  reason: string;
  requestedBy?: Schema.Types.ObjectId;
  notes?: string;
  status: EGabsRefundRequestStatus;
  createdDate: Date;
  updatedDate: Date;
}

const schema = new Schema<IGabsRefundRequest>({
  transactionId: { type: Schema.Types.ObjectId, required: true, ref: EModels.TRANSACTION, index: true },
  auctionId: { type: Schema.Types.ObjectId, required: true, ref: EModels.AUCTION, index: true },
  itemId: { type: Schema.Types.ObjectId, required: true, ref: EModels.ITEM },
  buyerId: { type: Schema.Types.ObjectId, required: true, ref: EModels.BIDDER },
  amount: { type: Number, required: true },
  currency: { type: String, required: true, trim: true },
  reason: { type: String, required: true, trim: true },
  requestedBy: { type: Schema.Types.ObjectId, ref: EModels.USER },
  notes: { type: String, trim: true },
  status: {
    type: String,
    enum: Object.values(EGabsRefundRequestStatus),
    default: EGabsRefundRequestStatus.OPEN,
    required: true,
  },
}, {
  timestamps: {
    createdAt: 'createdDate',
    updatedAt: 'updatedDate',
  },
});

schema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: function (_doc, ret) {
    delete ret._id;
    delete ret.__t;
  },
});

export const GabsRefundRequest = model<IGabsRefundRequest>(EModels.GABS_REFUND_REQUEST, schema);
