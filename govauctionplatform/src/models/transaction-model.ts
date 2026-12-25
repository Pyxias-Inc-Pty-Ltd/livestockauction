import { Schema, model, Document } from 'mongoose';
import { EGabsPaymentStatus, EModels, EPaymentStatus, EPushMessageReason, ETransactionType, KEY_SECRET, paymentStatus, purchasePaymentFailedTemplate, purchasePaymentTemplate, refundFailedTemplate, refundTemplate, reservePricePaymentFailedTemplate, reservePricePaymentTemplate, SERVICE_URLS, transactionType } from '../globals';
import { firebase } from '../index';
import { InternalServerError, NotFoundError } from '../shared/errors';
import { IItem } from './item-model';
import { IBidder } from './user-model';
import * as axios from 'axios';

/**
 * Copy of the GABS account the payment was made against, taken when the payment is
 * created so later edits to accounts or lots cannot move money already collected,
 * plus the payment's posting state.
 */
export interface IGabsPaymentCopy {
  accountId: Schema.Types.ObjectId;
  segment1: string;
  segment2: string;
  accountName: string;
  status: EGabsPaymentStatus;
  batchId?: Schema.Types.ObjectId;
  /** When the payment first became READY to post (used for the posting reminder). */
  readyAt?: Date;
}

export interface ITransaction extends Document {
  auctionId: Schema.Types.ObjectId;
  itemId: Schema.Types.ObjectId;
  buyerId: Schema.Types.ObjectId;
  sellerId: Schema.Types.ObjectId;
  currency: string;
  amount: number;
  paymentMethod?: string;
  status: paymentStatus;
  relatedTransaction?: Schema.Types.ObjectId;
  externalReference?: string;
  metadata: any;
  transactionType: transactionType;
  gabs?: IGabsPaymentCopy;
  /** Winner payment deadline stamped on the winner's purchase placeholder. */
  paymentDueAt?: Date;
  createdDate: any;
}

export interface ITransactionInput {
  auctionId: Schema.Types.ObjectId;
  itemId: Schema.Types.ObjectId;
  currency: string;
  buyerId: Schema.Types.ObjectId;
  sellerId: Schema.Types.ObjectId;
  amount: number;
  metadata?: any;
  transactionType: transactionType;
  relatedTransaction?: Schema.Types.ObjectId;
  gabs?: IGabsPaymentCopy;
  paymentDueAt?: Date;
}

export interface IUpdateTransactionInput {
  status?: paymentStatus;
  externalReference?: string;
}

const gabsCopySchema = new Schema<IGabsPaymentCopy>({
  accountId: { type: Schema.Types.ObjectId, required: true, ref: EModels.GABS_ACCOUNT },
  segment1: { type: String, required: true, trim: true, minlength: 4, maxlength: 4 },
  segment2: { type: String, required: true, trim: true, minlength: 5, maxlength: 5 },
  accountName: { type: String, required: true, trim: true },
  status: {
    type: String,
    required: true,
    enum: Object.values(EGabsPaymentStatus),
    default: EGabsPaymentStatus.NOT_READY
  },
  batchId: { type: Schema.Types.ObjectId, ref: EModels.GABS_BATCH },
  readyAt: { type: Date },
}, { _id: false });

const schema = new Schema<ITransaction>({
  auctionId: { type: Schema.Types.ObjectId, required: true, ref: EModels.AUCTION },
  itemId: { type: Schema.Types.ObjectId, required: true, ref: EModels.ITEM },
  buyerId: { type: Schema.Types.ObjectId, required: true, ref: EModels.BIDDER },
  sellerId: { type: Schema.Types.ObjectId, required: true, ref: EModels.SELLER },
  amount: { type: Number, required: true },
  paymentMethod: { type: String, trim: true },
  metadata: { type: Map },
  currency: { type: String, trim: true, required: true },
  status: { type: String, default: EPaymentStatus.PENDING, enum: [EPaymentStatus.CANCELLED, EPaymentStatus.COMPLETED, EPaymentStatus.FAILED, EPaymentStatus.PENDING] },
  relatedTransaction: { type: Schema.Types.ObjectId, ref: EModels.TRANSACTION },
  externalReference: { type: String, trim: true },
  transactionType: { type: String, required: true, enum: [ETransactionType.PURCHASE, ETransactionType.REFUND, ETransactionType.RESERVATION] },
  gabs: { type: gabsCopySchema, default: undefined },
  paymentDueAt: { type: Date }
}, {
  timestamps: {
    createdAt: "createdDate"
  }
});

schema.set('toJSON', {
  virtuals: true,
  versionKey: false,
  transform: function (doc, ret) {
    delete ret._id;
    delete ret.__t;
  }
});

schema.pre('save', async function(next) {
  if (!this.isNew && this.isModified('status')) {
    this.$locals.isPaymentStatusModified = true;
  } else {
    this.$locals.isPaymentStatusModified = false;
  }
  next();
});

// Post-save hook for transaction schema
schema.post('save', async function (doc) {
  try {
    if (this.$locals.isPaymentStatusModified) {
      const sess = doc.$session();
      if (!sess) {
        throw new InternalServerError('A mongodb session is required on the transaction-model post save hook');
      }

      const [buyer, item] = await Promise.all([
        doc.$model(EModels.USER).findById(doc.buyerId, { firebaseTokenId: 1 }).session(sess),
        doc.$model(EModels.ITEM).findById(doc.itemId, { title: 1 }).session(sess)
      ]);

      if (!buyer) {
        throw new NotFoundError('User not found');
      }

      if (!item) {
        throw new NotFoundError('Item not found');
      }

      const firebaseTokenId = (buyer as IBidder).firebaseTokenId;
      const email = (buyer as IBidder).email;
      let notificationTrigger = null;
      let notificationMessage = "";
      let pmr = "";
      let htmlContent = "";

      switch (doc.transactionType) {
        case "RESERVATION":
          pmr = doc.status === EPaymentStatus.COMPLETED ? EPushMessageReason.NOTIFY_USER_OF_SUCCESSFUL_RESERVE_PRICE_PAYMENT : EPushMessageReason.NOTIFY_USER_OF_UNSUCCESSFUL_RESERVE_PRICE_PAYMENT;
          notificationTrigger = await doc.$model(EModels.NOTIFICATION_TRIGGER).findOne({ name: doc.status === EPaymentStatus.COMPLETED ? EPushMessageReason.NOTIFY_USER_OF_SUCCESSFUL_RESERVE_PRICE_PAYMENT : EPushMessageReason.NOTIFY_USER_OF_UNSUCCESSFUL_RESERVE_PRICE_PAYMENT }, { _id: 1 }).session(sess);
          notificationMessage = `Your payment for reservation of "${(item as any).title.en}" has ${doc.status === EPaymentStatus.COMPLETED ? 'been completed successfully' : 'failed'}.`;
          htmlContent = doc.status === EPaymentStatus.COMPLETED ? reservePricePaymentTemplate.replace('[UserName]', (buyer as IBidder).isOrganization ? (buyer as IBidder).name as string : (buyer as IBidder).firstName as string).replace('[ItemName]', (item as IItem).title.en) : reservePricePaymentFailedTemplate.replace('[UserName]', (buyer as IBidder).isOrganization ? (buyer as IBidder).name as string : (buyer as IBidder).firstName as string).replace('[ItemName]', (item as IItem).title.en);
          break;
        case "PURCHASE":
          pmr = doc.status === EPaymentStatus.COMPLETED ? EPushMessageReason.NOTIFY_USER_OF_SUCCESSFUL_PURCHASE_PAYMENT : EPushMessageReason.NOTIFY_USER_OF_UNSUCCESSFUL_PURCHASE_PAYMENT;
          notificationTrigger = await doc.$model(EModels.NOTIFICATION_TRIGGER).findOne({ name: doc.status === EPaymentStatus.COMPLETED ? EPushMessageReason.NOTIFY_USER_OF_SUCCESSFUL_PURCHASE_PAYMENT : EPushMessageReason.NOTIFY_USER_OF_UNSUCCESSFUL_PURCHASE_PAYMENT }, { _id: 1 }).session(sess);
          notificationMessage = `Your payment for purchase of "${(item as any).title.en}" has ${doc.status === EPaymentStatus.COMPLETED ? 'been completed successfully' : 'failed'}.`;
          htmlContent = doc.status === EPaymentStatus.COMPLETED ? purchasePaymentTemplate.replace('[UserName]', (buyer as IBidder).isOrganization ? (buyer as IBidder).name as string : (buyer as IBidder).firstName as string).replace('[ItemName]', (item as IItem).title.en) : purchasePaymentFailedTemplate.replace('[UserName]', (buyer as IBidder).isOrganization ? (buyer as IBidder).name as string : (buyer as IBidder).firstName as string).replace('[ItemName]', (item as IItem).title.en);
          break;
        default: // Assumes REFUND
          pmr = doc.status === EPaymentStatus.COMPLETED ? EPushMessageReason.NOTIFY_USER_OF_SUCCESSFUL_REFUND : EPushMessageReason.NOTIFY_USER_OF_UNSUCCESSFUL_REFUND;
          notificationTrigger = await doc.$model(EModels.NOTIFICATION_TRIGGER).findOne({ name: doc.status === EPaymentStatus.COMPLETED ? EPushMessageReason.NOTIFY_USER_OF_SUCCESSFUL_REFUND : EPushMessageReason.NOTIFY_USER_OF_UNSUCCESSFUL_REFUND }, { _id: 1 }).session(sess);
          notificationMessage = `Your refund for "${(item as any).title.en}" has ${doc.status === EPaymentStatus.COMPLETED ? 'been completed successfully' : 'failed'}.`;
          htmlContent = doc.status === EPaymentStatus.COMPLETED ? refundTemplate.replace('[UserName]', (buyer as IBidder).isOrganization ? (buyer as IBidder).name as string : (buyer as IBidder).firstName as string).replace('[ItemName]', (item as IItem).title.en) : refundFailedTemplate.replace('[UserName]', (buyer as IBidder).isOrganization ? (buyer as IBidder).name as string : (buyer as IBidder).firstName as string).replace('[ItemName]', (item as IItem).title.en);
          break;
      }

      if (!notificationTrigger) {
        throw new InternalServerError('Notification trigger not found');
      }

      // Create notification object
      const newNotificationObject = await doc.$model(EModels.NOTIFICATION_OBJECT).create([{
        trigger: notificationTrigger.id,
        entity: doc.id,
        onEntityModel: EModels.TRANSACTION
      }], { session: sess });

      // Create notification change
      await doc.$model(EModels.NOTIFICATION_CHANGE).create([{
        notificationObject: (newNotificationObject as any)._id,
        actor: buyer._id,
        onActorModel: EModels.USER
      }], { session: sess });

      // Create notification
      await doc.$model(EModels.NOTIFICATION).create([{
        notificationObject: (newNotificationObject as any)._id,
        notifier: buyer._id,
        onNotifierModel: EModels.USER,
        notificationMessage
      }], { session: sess });

      const title = `Transaction ${doc.status === EPaymentStatus.COMPLETED ? 'completed' : 'failed'}`;

      // Queue the email instead of sending directly
      await axios.default.post(`${SERVICE_URLS.onlineAuctionQueueURI}/emailQueue/add-job`, {
        data: {
          subject: title,
          email,
          message: htmlContent
        }
      }, {
        headers: {
          "Content-Type": "application/json",
          "x-api-key": KEY_SECRET
        }
      });

      // Check for firebase token
      if (firebaseTokenId) {
        // Construct message
        const message = {
          data: {
            pmr
          },
          notification: {
            title,
            body: notificationMessage
          },
          token: firebaseTokenId
        };
        await firebase.messaging().send(message);
      }
    }
  } catch (error) {
    console.error('Error sending notification:', error);
  }
});

export const Transaction = model<ITransaction>(EModels.TRANSACTION, schema);
