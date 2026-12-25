import { Schema, Document, model } from 'mongoose';
import { EGabsBatchStatus, EModels } from '../globals';

export interface IGabsBatchLine {
  batchRecordNo: number;
  segment1: string;
  segment2: string;
  amount: number;
  transactionIds: Array<Schema.Types.ObjectId>;
  gabsBatchNumber?: string;
  errorCode?: string;
}

export interface IGabsBatch extends Document {
  auctionId: Schema.Types.ObjectId;
  postedBy: Schema.Types.ObjectId;
  orgBatchNo: string;
  batchDate: Date;
  status: EGabsBatchStatus;
  lines: Array<IGabsBatchLine>;
  /** When admins were alerted that a SENT batch had no GABS result after 24h. */
  resultAlertSentAt?: Date;
  createdDate: Date;
  updatedDate: Date;
}

const gabsBatchLineSchema = new Schema<IGabsBatchLine>({
  batchRecordNo: { type: Number, required: true },
  segment1: { type: String, required: true, trim: true },
  segment2: { type: String, required: true, trim: true },
  amount: { type: Number, required: true },
  transactionIds: [{ type: Schema.Types.ObjectId, ref: EModels.TRANSACTION }],
  gabsBatchNumber: { type: String, trim: true },
  errorCode: { type: String, trim: true },
}, { _id: false });

const schema = new Schema<IGabsBatch>({
  auctionId: { type: Schema.Types.ObjectId, required: true, ref: EModels.AUCTION, index: true },
  postedBy: { type: Schema.Types.ObjectId, required: true, ref: EModels.USER },
  orgBatchNo: { type: String, required: true, trim: true, maxlength: 60 },
  batchDate: { type: Date, required: true },
  status: {
    type: String,
    enum: Object.values(EGabsBatchStatus),
    default: EGabsBatchStatus.SENDING,
    required: true
  },
  lines: [gabsBatchLineSchema],
  resultAlertSentAt: { type: Date }
}, {
  timestamps: {
    createdAt: "createdDate",
    updatedAt: "updatedDate"
  }
});

// Backstop: ORG_BATCH_NO identifies a batch in GABS and must never be reused.
schema.index({ orgBatchNo: 1 }, { unique: true });

schema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: function (_doc, ret) {
    delete ret._id;
    delete ret.__t;
  }
});

export const GabsBatch = model<IGabsBatch>(EModels.GABS_BATCH, schema);
