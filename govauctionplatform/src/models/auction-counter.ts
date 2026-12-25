import { Schema, Document, model } from 'mongoose';
import { EModels } from '../globals';

// Single counter document keyed by a fixed _id, incremented with $inc so two
// concurrent auction creations can never be handed the same number.
export const AUCTION_NUMBER_COUNTER_ID = 'auctionNumber';

export interface IAuctionCounter extends Document {
  _id: string;
  sequenceValue: number;
  createdDate: Date;
  updatedDate: Date;
}

const schema = new Schema<IAuctionCounter>({
  _id: { type: String, required: true },
  sequenceValue: { type: Number, required: true, default: 0 }
}, {
  timestamps: {
    createdAt: "createdDate",
    updatedAt: "updatedDate"
  }
});

schema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: function (_doc, ret) {
    delete ret.__t;
  }
});

export const AuctionCounter = model<IAuctionCounter>(EModels.AUCTION_COUNTER, schema);
