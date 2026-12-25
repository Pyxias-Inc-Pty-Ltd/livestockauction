export type userType = "BIDDER" | "ADMIN" | "SELLER" | "AUCTION_APPROVER";
export type adminType = "SUPER";
export type transactionType = "REFUND" | "PURCHASE" | "RESERVATION";
export type itemStatus = "NOT_BEGUN" | "ACTIVE" | "ENDED" | "CANCELLED" | "AWAITING_FLOOR_REASSIGNMENT";
export type strikeReason = "NON_PAYMENT";
export interface IStrike {
  auctionId: string;
  itemId: string;
  reason: strikeReason;
  createdAt: Date;
}
export type auctionStatus = "NOT_BEGUN" | "ACTIVE" | "ENDED" | "CANCELLED";
export type animalSpecies = "BOVINE" | "EQUINE" | "CAPRINE" | "OVINE" | "PORCINE";
export type paymentStatus = "PENDING" | "FAILED" | "COMPLETED" | "CANCELLED";
export type paymentProvider = `${EPaymentProvider}`;
export type genderType = "MALE" | "FEMALE" | "MIXED";
export type participationType = "CITIZEN_ONLY" | "EVERYONE";
export type sectorType = "GOVERNMENT" | "PRIVATE";
export type productStatus = "DRAFT" | "ACTIVE" | "INACTIVE" | "OUT_OF_STOCK";
export type productCondition = "NEW" | "USED" | "REFURBISHED";
export type publishedStatus = "PUBLISHED" | "UNPUBLISHED" | "IN_REVIEW" | "REJECTED";
export type languageType = `${ELanguageType}`;
export type identityNumberVerificationStatus = "PENDING" | "VERIFIED" | "VERIFICATION_REJECTED";
export type fauxObject = {[key: string]: any};

export const ENVIRONMENT_PRODUCTION: string = "production";

// Keycloak configuration
export const KEYCLOAK_URL = process.env.KEYCLOAK_URL as string;
export const KEYCLOAK_REALM = process.env.KEYCLOAK_REALM ?? 'auctions';
/** Resource-server client (auction-platform-api) — used for audience validation and resource_access lookup. No secret required. */
export const KEYCLOAK_CLIENT_ID = process.env.KEYCLOAK_CLIENT_ID as string;
/** M2M admin client (auction-platform-admin) — used exclusively for Keycloak Admin API calls via client_credentials grant. */
export const KEYCLOAK_ADMIN_CLIENT_ID = process.env.KEYCLOAK_ADMIN_CLIENT_ID as string;
export const KEYCLOAK_ADMIN_CLIENT_SECRET = process.env.KEYCLOAK_ADMIN_CLIENT_SECRET as string;
/** Public PKCE client (auction-platform-frontend) — used by the BFF for PKCE code exchange and token refresh. */
export const KEYCLOAK_FRONTEND_CLIENT_ID = process.env.KEYCLOAK_FRONTEND_CLIENT_ID as string;

// Sealed bid encryption key — must be a 64-char hex string (32 bytes / 256 bits).
// Generate with:  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
// NEVER commit the real value; set via environment variable in production.
export const SEALED_BID_ENCRYPTION_KEY = process.env.SEALED_BID_ENCRYPTION_KEY as string;

export const LIST_LIMIT_NUMBER = 20;
export const SALT_ROUNDS = 12;
export const MAX_LIST_LIMIT_NUMBER = 100;
export const GENERIC_ERROR_MESSAGE = "Something went wrong, please try again later";
export const ESCAPE_HTTP_ORIGIN_SOCKET_IO = "http://localhost:3000"; // TODO: Update before production
export const LOCAL_NATIONALITY = 'BW';
export const LOCAL_CURRENCY = 'BWP';
export const LOCALY_COUNTRY_ALPHA_3_CODE = 'BWA';
export const DEFAULT_LANG = 'en-gb';
export const DEFAULT_PAYMENT_EMAIL = 'customer@paygate.co.za';
export const MAX_GEO_DISTANCE_AUCTION = 20000; // Meters

// Large base64 image asset lives in its own module so globals.ts stays readable/diffable.
export { BOTSWANA_COAT_OF_ARMS } from './shared/botswana-coat-of-arms';

export const FIREBASE_SERVICE_ACCOUNT_CREDENTIALS = process.env.FIREBASE_SERVICE_ACCOUNT_CREDENTIALS as string;
export const ID_VERIFICATION_API_KEY = process.env.ID_VERIFICATION_API_KEY as string;
// PAYGATE_ID is now per-seller; the global is a fallback only.
export const PAYGATE_ID = process.env.PAYGATE_ID as string;
export const PAYGATE_ENCRYPTION_KEY = process.env.PAYGATE_ENCRYPTION_KEY as string;
export const PAYHOST_ENCRYPTION_KEY = process.env.PAYHOST_ENCRYPTION_KEY as string;
export const KEY_SECRET = process.env.KEY_SECRET as string;
export const BAITS_API_TOKEN = process.env.BAITS_API_TOKEN as string;
export const ELASTICSEARCH_NODE = process.env.ELASTICSEARCH_NODE as string;
export const ELASTICSEARCH_USERNAME = process.env.ELASTICSEARCH_USERNAME as string;
export const ELASTICSEARCH_PASSWORD = process.env.ELASTICSEARCH_PASSWORD as string;
export const MONGO_DB_HOST = process.env.MONGO_DB_HOST ?? 'localhost:27017';
export const MONGO_DB_USER = process.env.MONGO_DB_USER;
export const MONGO_DB_PASS = process.env.MONGO_DB_PASS;
export const REDIS_HOST = process.env.REDIS_HOST ?? 'localhost';
export const REDIS_PORT = process.env.REDIS_PORT ?? '6379';
export const REDIS_PASS = process.env.REDIS_PASS;

// GABS revenue posting configuration (see the GABS revenue posting spec).
// Connect string is an Easy Connect string or a full Oracle connect descriptor.
// GABS_DB_TNS/GABS_DB_PASS are accepted as fallbacks for older local env files.
export const GABS_DB_CONNECT = (process.env.GABS_DB_CONNECT ?? process.env.GABS_DB_TNS) as string;
export const GABS_DB_USER = process.env.GABS_DB_USER as string;
export const GABS_DB_PASSWORD = (process.env.GABS_DB_PASSWORD ?? process.env.GABS_DB_PASS) as string;
export const GABS_SOURCE_NAME = process.env.GABS_SOURCE_NAME ?? '0501';
export const GABS_COMPUTER_SYSTEM = process.env.GABS_COMPUTER_SYSTEM ?? 'MOA_0501';
export const GABS_REV_COLLECTOR_ID = process.env.GABS_REV_COLLECTOR_ID ?? 'XXDFRC_VIR';
export const GABS_REV_OFFICE = process.env.GABS_REV_OFFICE ?? 'VIR';
export const GABS_PAYMENT_METHOD = process.env.GABS_PAYMENT_METHOD ?? 'ONLINE VIR';
export const GABS_POST_REMINDER_DAYS = Number(process.env.GABS_POST_REMINDER_DAYS ?? 7);
export const GABS_POSTING_ENABLED = process.env.GABS_POSTING_ENABLED === 'true';
export const GABS_TEST_BATCH_DATE = process.env.GABS_TEST_BATCH_DATE;
// Oracle view names (kept configurable because the GABS interface view names/columns are
// still being confirmed with GABS — see the open questions in the spec).
export const GABS_ACCOUNT_MASTER_VIEW = process.env.GABS_ACCOUNT_MASTER_VIEW ?? 'xxgabs_account_master';
export const GABS_INTERFACE_VIEW = process.env.GABS_INTERFACE_VIEW ?? 'xxgabs_rodm_interface_user_v';
// Exact message required by the spec when a refund is attempted after the GABS cut-off.
export const GABS_POST_CUTOFF_REFUND_MESSAGE =
  'This payment has been sent to GABS and cannot be refunded through PayGate. ' +
  'Refund it through the Accountant General\u2019s process.';

// Use mongodb+srv (Atlas) when credentials are provided, otherwise plain mongodb (local)
const mongoDBURI = (MONGO_DB_USER && MONGO_DB_PASS)
  ? `mongodb+srv://${MONGO_DB_USER}:${MONGO_DB_PASS}@${MONGO_DB_HOST}/bwgovauctionplatform?retryWrites=true&w=majority&appName=Cluster0`
  : `mongodb://${MONGO_DB_HOST}/bwgovauctionplatform?retryWrites=true&w=majority`;

export const SERVICE_URLS: {[key: string]: string} = {
  mongoDBURI,
  paygateBaseURI: "https://secure.paygate.co.za/payweb3",
  clientURI: process.env.CLIENT_BASE_URI || "https://onlineauction-uat.gov.bw",
  baits3URICore: "http://bifrost-baits3.gov.bw:90/api/core/v1/api",
  animalhealthURI: "https://lmsserv.auctiondev.xyz",
  idVerificationURI: "http://idverification-acc.gov.bw:8081/api/v1",
  onlineAuctionQueueURI: process.env.QUEUE_SERVICE_URL || "http://localhost:8822",
  auctionsGovServerBaseURI: process.env.SERVER_BASE_URI || "https://onlineauction-uat.gov.bw",
}

export const COUNTRY_PHONE_CODES = [{"country":"Afghanistan","code":"93","iso":"AF"},
{"country":"Albania","code":"355","iso":"AL"},
{"country":"Algeria","code":"213","iso":"DZ"},
{"country":"American Samoa","code":"1-684","iso":"AS"},
{"country":"Andorra","code":"376","iso":"AD"},
{"country":"Angola","code":"244","iso":"AO"},
{"country":"Anguilla","code":"1-264","iso":"AI"},
{"country":"Antarctica","code":"672","iso":"AQ"},
{"country":"Antigua and Barbuda","code":"1-268","iso":"AG"},
{"country":"Argentina","code":"54","iso":"AR"},
{"country":"Armenia","code":"374","iso":"AM"},
{"country":"Aruba","code":"297","iso":"AW"},
{"country":"Australia","code":"61","iso":"AU"},
{"country":"Austria","code":"43","iso":"AT"},
{"country":"Azerbaijan","code":"994","iso":"AZ"},
{"country":"Bahamas","code":"1-242","iso":"BS"},
{"country":"Bahrain","code":"973","iso":"BH"},
{"country":"Bangladesh","code":"880","iso":"BD"},
{"country":"Barbados","code":"1-246","iso":"BB"},
{"country":"Belarus","code":"375","iso":"BY"},
{"country":"Belgium","code":"32","iso":"BE"},
{"country":"Belize","code":"501","iso":"BZ"},
{"country":"Benin","code":"229","iso":"BJ"},
{"country":"Bermuda","code":"1-441","iso":"BM"},
{"country":"Bhutan","code":"975","iso":"BT"},
{"country":"Bolivia","code":"591","iso":"BO"},
{"country":"Bosnia and Herzegovina","code":"387","iso":"BA"},
{"country":"Botswana","code":"267","iso":"BW"},
{"country":"Brazil","code":"55","iso":"BR"},
{"country":"British Indian Ocean Territory","code":"246","iso":"IO"},
{"country":"British Virgin Islands","code":"1-284","iso":"VG"},
{"country":"Brunei","code":"673","iso":"BN"},
{"country":"Bulgaria","code":"359","iso":"BG"},
{"country":"Burkina Faso","code":"226","iso":"BF"},
{"country":"Burundi","code":"257","iso":"BI"},
{"country":"Cambodia","code":"855","iso":"KH"},
{"country":"Cameroon","code":"237","iso":"CM"},
{"country":"Canada","code":"1","iso":"CA"},
{"country":"Cape Verde","code":"238","iso":"CV"},
{"country":"Cayman Islands","code":"1-345","iso":"KY"},
{"country":"Central African Republic","code":"236","iso":"CF"},
{"country":"Chad","code":"235","iso":"TD"},
{"country":"Chile","code":"56","iso":"CL"},
{"country":"China","code":"86","iso":"CN"},
{"country":"Christmas Island","code":"61","iso":"CX"},
{"country":"Cocos Islands","code":"61","iso":"CC"},
{"country":"Colombia","code":"57","iso":"CO"},
{"country":"Comoros","code":"269","iso":"KM"},
{"country":"Cook Islands","code":"682","iso":"CK"},
{"country":"Costa Rica","code":"506","iso":"CR"},
{"country":"Croatia","code":"385","iso":"HR"},
{"country":"Cuba","code":"53","iso":"CU"},
{"country":"Curacao","code":"599","iso":"CW"},
{"country":"Cyprus","code":"357","iso":"CY"},
{"country":"Czech Republic","code":"420","iso":"CZ"},
{"country":"Democratic Republic of the Congo","code":"243","iso":"CD"},
{"country":"Denmark","code":"45","iso":"DK"},
{"country":"Djibouti","code":"253","iso":"DJ"},
{"country":"Dominica","code":"1-767","iso":"DM"},
{"country":"Dominican Republic","code":"1-809, 1-829, 1-849","iso":"DO"},
{"country":"East Timor","code":"670","iso":"TL"},
{"country":"Ecuador","code":"593","iso":"EC"},
{"country":"Egypt","code":"20","iso":"EG"},
{"country":"El Salvador","code":"503","iso":"SV"},
{"country":"Equatorial Guinea","code":"240","iso":"GQ"},
{"country":"Eritrea","code":"291","iso":"ER"},
{"country":"Estonia","code":"372","iso":"EE"},
{"country":"Ethiopia","code":"251","iso":"ET"},
{"country":"Falkland Islands","code":"500","iso":"FK"},
{"country":"Faroe Islands","code":"298","iso":"FO"},
{"country":"Fiji","code":"679","iso":"FJ"},
{"country":"Finland","code":"358","iso":"FI"},
{"country":"France","code":"33","iso":"FR"},
{"country":"French Polynesia","code":"689","iso":"PF"},
{"country":"Gabon","code":"241","iso":"GA"},
{"country":"Gambia","code":"220","iso":"GM"},
{"country":"Georgia","code":"995","iso":"GE"},
{"country":"Germany","code":"49","iso":"DE"},
{"country":"Ghana","code":"233","iso":"GH"},
{"country":"Gibraltar","code":"350","iso":"GI"},
{"country":"Greece","code":"30","iso":"GR"},
{"country":"Greenland","code":"299","iso":"GL"},
{"country":"Grenada","code":"1-473","iso":"GD"},
{"country":"Guam","code":"1-671","iso":"GU"},
{"country":"Guatemala","code":"502","iso":"GT"},
{"country":"Guernsey","code":"44-1481","iso":"GG"},
{"country":"Guinea","code":"224","iso":"GN"},
{"country":"Guinea-Bissau","code":"245","iso":"GW"},
{"country":"Guyana","code":"592","iso":"GY"},
{"country":"Haiti","code":"509","iso":"HT"},
{"country":"Honduras","code":"504","iso":"HN"},
{"country":"Hong Kong","code":"852","iso":"HK"},
{"country":"Hungary","code":"36","iso":"HU"},
{"country":"Iceland","code":"354","iso":"IS"},
{"country":"India","code":"91","iso":"IN"},
{"country":"Indonesia","code":"62","iso":"ID"},
{"country":"Iran","code":"98","iso":"IR"},
{"country":"Iraq","code":"964","iso":"IQ"},
{"country":"Ireland","code":"353","iso":"IE"},
{"country":"Isle of Man","code":"44-1624","iso":"IM"},
{"country":"Israel","code":"972","iso":"IL"},
{"country":"Italy","code":"39","iso":"IT"},
{"country":"Ivory Coast","code":"225","iso":"CI"},
{"country":"Jamaica","code":"1-876","iso":"JM"},
{"country":"Japan","code":"81","iso":"JP"},
{"country":"Jersey","code":"44-1534","iso":"JE"},
{"country":"Jordan","code":"962","iso":"JO"},
{"country":"Kazakhstan","code":"7","iso":"KZ"},
{"country":"Kenya","code":"254","iso":"KE"},
{"country":"Kiribati","code":"686","iso":"KI"},
{"country":"Kosovo","code":"383","iso":"XK"},
{"country":"Kuwait","code":"965","iso":"KW"},
{"country":"Kyrgyzstan","code":"996","iso":"KG"},
{"country":"Laos","code":"856","iso":"LA"},
{"country":"Latvia","code":"371","iso":"LV"},
{"country":"Lebanon","code":"961","iso":"LB"},
{"country":"Lesotho","code":"266","iso":"LS"},
{"country":"Liberia","code":"231","iso":"LR"},
{"country":"Libya","code":"218","iso":"LY"},
{"country":"Liechtenstein","code":"423","iso":"LI"},
{"country":"Lithuania","code":"370","iso":"LT"},
{"country":"Luxembourg","code":"352","iso":"LU"},
{"country":"Macao","code":"853","iso":"MO"},
{"country":"Macedonia","code":"389","iso":"MK"},
{"country":"Madagascar","code":"261","iso":"MG"},
{"country":"Malawi","code":"265","iso":"MW"},
{"country":"Malaysia","code":"60","iso":"MY"},
{"country":"Maldives","code":"960","iso":"MV"},
{"country":"Mali","code":"223","iso":"ML"},
{"country":"Malta","code":"356","iso":"MT"},
{"country":"Marshall Islands","code":"692","iso":"MH"},
{"country":"Mauritania","code":"222","iso":"MR"},
{"country":"Mauritius","code":"230","iso":"MU"},
{"country":"Mayotte","code":"262","iso":"YT"},
{"country":"Mexico","code":"52","iso":"MX"},
{"country":"Micronesia","code":"691","iso":"FM"},
{"country":"Moldova","code":"373","iso":"MD"},
{"country":"Monaco","code":"377","iso":"MC"},
{"country":"Mongolia","code":"976","iso":"MN"},
{"country":"Montenegro","code":"382","iso":"ME"},
{"country":"Montserrat","code":"1-664","iso":"MS"},
{"country":"Morocco","code":"212","iso":"MA"},
{"country":"Mozambique","code":"258","iso":"MZ"},
{"country":"Myanmar","code":"95","iso":"MM"},
{"country":"Namibia","code":"264","iso":"NA"},
{"country":"Nauru","code":"674","iso":"NR"},
{"country":"Nepal","code":"977","iso":"NP"},
{"country":"Netherlands","code":"31","iso":"NL"},
{"country":"Netherlands Antilles","code":"599","iso":"AN"},
{"country":"New Caledonia","code":"687","iso":"NC"},
{"country":"New Zealand","code":"64","iso":"NZ"},
{"country":"Nicaragua","code":"505","iso":"NI"},
{"country":"Niger","code":"227","iso":"NE"},
{"country":"Nigeria","code":"234","iso":"NG"},
{"country":"Niue","code":"683","iso":"NU"},
{"country":"North Korea","code":"850","iso":"KP"},
{"country":"Northern Mariana Islands","code":"1-670","iso":"MP"},
{"country":"Norway","code":"47","iso":"NO"},
{"country":"Oman","code":"968","iso":"OM"},
{"country":"Pakistan","code":"92","iso":"PK"},
{"country":"Palau","code":"680","iso":"PW"},
{"country":"Palestine","code":"970","iso":"PS"},
{"country":"Panama","code":"507","iso":"PA"},
{"country":"Papua New Guinea","code":"675","iso":"PG"},
{"country":"Paraguay","code":"595","iso":"PY"},
{"country":"Peru","code":"51","iso":"PE"},
{"country":"Philippines","code":"63","iso":"PH"},
{"country":"Pitcairn","code":"64","iso":"PN"},
{"country":"Poland","code":"48","iso":"PL"},
{"country":"Portugal","code":"351","iso":"PT"},
{"country":"Puerto Rico","code":"1-787, 1-939","iso":"PR"},
{"country":"Qatar","code":"974","iso":"QA"},
{"country":"Republic of the Congo","code":"242","iso":"CG"},
{"country":"Reunion","code":"262","iso":"RE"},
{"country":"Romania","code":"40","iso":"RO"},
{"country":"Russia","code":"7","iso":"RU"},
{"country":"Rwanda","code":"250","iso":"RW"},
{"country":"Saint Barthelemy","code":"590","iso":"BL"},
{"country":"Saint Helena","code":"290","iso":"SH"},
{"country":"Saint Kitts and Nevis","code":"1-869","iso":"KN"},
{"country":"Saint Lucia","code":"1-758","iso":"LC"},
{"country":"Saint Martin","code":"590","iso":"MF"},
{"country":"Saint Pierre and Miquelon","code":"508","iso":"PM"},
{"country":"Saint Vincent and the Grenadines","code":"1-784","iso":"VC"},
{"country":"Samoa","code":"685","iso":"WS"},
{"country":"San Marino","code":"378","iso":"SM"},
{"country":"Sao Tome and Principe","code":"239","iso":"ST"},
{"country":"Saudi Arabia","code":"966","iso":"SA"},
{"country":"Senegal","code":"221","iso":"SN"},
{"country":"Serbia","code":"381","iso":"RS"},
{"country":"Seychelles","code":"248","iso":"SC"},
{"country":"Sierra Leone","code":"232","iso":"SL"},
{"country":"Singapore","code":"65","iso":"SG"},
{"country":"Sint Maarten","code":"1-721","iso":"SX"},
{"country":"Slovakia","code":"421","iso":"SK"},
{"country":"Slovenia","code":"386","iso":"SI"},
{"country":"Solomon Islands","code":"677","iso":"SB"},
{"country":"Somalia","code":"252","iso":"SO"},
{"country":"South Africa","code":"27","iso":"ZA"},
{"country":"South Korea","code":"82","iso":"KR"},
{"country":"South Sudan","code":"211","iso":"SS"},
{"country":"Spain","code":"34","iso":"ES"},
{"country":"Sri Lanka","code":"94","iso":"LK"},
{"country":"Sudan","code":"249","iso":"SD"},
{"country":"Suriname","code":"597","iso":"SR"},
{"country":"Svalbard and Jan Mayen","code":"47","iso":"SJ"},
{"country":"Swaziland","code":"268","iso":"SZ"},
{"country":"Sweden","code":"46","iso":"SE"},
{"country":"Switzerland","code":"41","iso":"CH"},
{"country":"Syria","code":"963","iso":"SY"},
{"country":"Taiwan","code":"886","iso":"TW"},
{"country":"Tajikistan","code":"992","iso":"TJ"},
{"country":"Tanzania","code":"255","iso":"TZ"},
{"country":"Thailand","code":"66","iso":"TH"},
{"country":"Togo","code":"228","iso":"TG"},
{"country":"Tokelau","code":"690","iso":"TK"},
{"country":"Tonga","code":"676","iso":"TO"},
{"country":"Trinidad and Tobago","code":"1-868","iso":"TT"},
{"country":"Tunisia","code":"216","iso":"TN"},
{"country":"Turkey","code":"90","iso":"TR"},
{"country":"Turkmenistan","code":"993","iso":"TM"},
{"country":"Turks and Caicos Islands","code":"1-649","iso":"TC"},
{"country":"Tuvalu","code":"688","iso":"TV"},
{"country":"U.S. Virgin Islands","code":"1-340","iso":"VI"},
{"country":"Uganda","code":"256","iso":"UG"},
{"country":"Ukraine","code":"380","iso":"UA"},
{"country":"United Arab Emirates","code":"971","iso":"AE"},
{"country":"United Kingdom","code":"44","iso":"GB"},
{"country":"United States","code":"1","iso":"US"},
{"country":"Uruguay","code":"598","iso":"UY"},
{"country":"Uzbekistan","code":"998","iso":"UZ"},
{"country":"Vanuatu","code":"678","iso":"VU"},
{"country":"Vatican","code":"379","iso":"VA"},
{"country":"Venezuela","code":"58","iso":"VE"},
{"country":"Vietnam","code":"84","iso":"VN"},
{"country":"Wallis and Futuna","code":"681","iso":"WF"},
{"country":"Western Sahara","code":"212","iso":"EH"},
{"country":"Yemen","code":"967","iso":"YE"},
{"country":"Zambia","code":"260","iso":"ZM"},
{"country":"Zimbabwe","code":"263","iso":"ZW"}];

export interface GeoLocation {
 lat: number;
 lon: number;
}

export enum ELanguageType {
  ENGLISH = "en",
  SETSWANA = "tn"
}

export enum EAuctionStatus {
  ALL = "ALL",
  FRONT_VIEW = "FRONT_VIEW",
  NOT_BEGUN = "NOT_BEGUN",
  ACTIVE = "ACTIVE",
  ENDED = "ENDED",
  CANCELLED = "CANCELLED"
}

export enum EItemStatus {
  NOT_BEGUN = "NOT_BEGUN",
  ACTIVE = "ACTIVE",
  ENDED = "ENDED",
  CANCELLED = "CANCELLED",
  AWAITING_FLOOR_REASSIGNMENT = "AWAITING_FLOOR_REASSIGNMENT"
}

export enum EUserType {
  BIDDER = "BIDDER",
  SELLER = "SELLER",
  ADMIN = "ADMIN",
  AUCTION_APPROVER = "AUCTION_APPROVER",
}

export enum EAdminType {
  SUPER = "SUPER"
}

/**
 * Fine-grained permission strings used as Keycloak client roles.
 * Each role bundle (SELLER, BIDDER, SUPER_ADMIN, AUCTION_APPROVER) in Keycloak
 * is assigned the relevant subset of these permissions.
 */
export enum EPermission {
  // Auction
  AUCTION_CREATE      = 'auction:create',
  AUCTION_READ        = 'auction:read',
  AUCTION_UPDATE      = 'auction:update',
  AUCTION_DELETE      = 'auction:delete',
  AUCTION_APPROVE     = 'auction:approve',
  AUCTION_REJECT      = 'auction:reject',
  AUCTION_UNPUBLISH   = 'auction:unpublish',
  AUCTION_MANAGE      = 'auction:manage',
  AUCTION_REPORT      = 'auction:report',

  // Lot (item)
  LOT_CREATE          = 'lot:create',
  LOT_READ            = 'lot:read',
  LOT_MANAGE          = 'lot:manage',
  LOT_BID             = 'lot:bid',
  LOT_BID_READ        = 'lot:bid:read',

  // Collection
  COLLECTION_VALIDATE  = 'collection:validate',
  COLLECTION_DISPUTE   = 'collection:dispute',
  COLLECTION_RESOLVE   = 'collection:resolve',
  COLLECTION_REFUND    = 'collection:refund',
  COLLECTION_READ      = 'collection:read',
  COLLECTION_READ_OWN  = 'collection:read:own',
  COLLECTION_OTP_RESEND = 'collection:otp:resend',

  // User management
  USER_READ             = 'user:read',
  USER_BIDDER_READ      = 'user:bidder:read',
  USER_MANAGE           = 'user:manage',
  USER_DELETE           = 'user:delete',
  USER_REPORT           = 'user:report',
  USER_VERIFY_SELF      = 'user:verify:self',
  USER_APPROVER_MANAGE  = 'user:approver:manage',
  USER_APPROVER_READ    = 'user:approver:read',

  // Transaction
  TRANSACTION_READ      = 'transaction:read',
  TRANSACTION_RESERVE   = 'transaction:reserve',
  TRANSACTION_PURCHASE  = 'transaction:purchase',

  // GABS revenue posting
  GABS_POST             = 'gabs:post',

  // Notification
  NOTIFICATION_READ            = 'notification:read',
  NOTIFICATION_TRIGGER_MANAGE  = 'notification:trigger:manage',

  // Forum
  FORUM_READ   = 'forum:read',
  FORUM_WRITE  = 'forum:write',

  // Message
  MESSAGE_READ   = 'message:read',
  MESSAGE_WRITE  = 'message:write',

  // Form
  FORM_READ    = 'form:read',
  FORM_MANAGE  = 'form:manage',
}

export enum EPublishedStatus {
  PUBLISHED = "PUBLISHED",
  UNPUBLISHED = "UNPUBLISHED",
  IN_REVIEW = "IN_REVIEW",
  REJECTED = "REJECTED",
}

export enum EAccessScope {
  API = "API"
}

export enum EPaymentStatus {
  PENDING = "PENDING",
  FAILED = "FAILED",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED"
}

export enum ETransactionType {
  REFUND = "REFUND",
  PURCHASE = "PURCHASE",
  RESERVATION = "RESERVATION"
}

// GABS posting state of a payment (see docs/payment-system.md and the GABS revenue posting spec)
export enum EGabsPaymentStatus {
  NOT_READY = "NOT_READY",
  READY = "READY",
  REFUND_HOLD = "REFUND_HOLD",
  EXCLUDED = "EXCLUDED",
  BATCHED = "BATCHED",
  POSTED = "POSTED",
  ERROR = "ERROR"
}

export enum EGabsBatchStatus {
  SENDING = "SENDING",
  SENT = "SENT",
  POSTED = "POSTED",
  PARTLY_FAILED = "PARTLY_FAILED"
}

export enum EGabsVerificationStatus {
  VERIFIED = "VERIFIED",
  UNVERIFIED = "UNVERIFIED",
  INVALID = "INVALID"
}

export enum EModels {
  ADMIN = "Admin",
  USER = "User",
  BIDDER = "Bidder",
  SELLER = "Seller",
  FORM = "Form",
  AUCTION_APPROVER = "AuctionApprover",
  ITEM = "Item",
  PRODUCT = "Product",
  AUCTION = "Auction",
  BID = "Bid",
  BIDDER_COUNTER = "BidderCounter",
  TRANSACTION = "Transaction",
  COLLECTION = "Collection",
  CATEGORY = "Category",
  MESSAGE = "Message",
  CHAT = "Chat",
  TOKEN = "Token",
  FORUM = "Forum",
  FORUM_COMMENT = "ForumComment",
  NOTIFICATION = "Notification",
  NOTIFICATION_OBJECT = "NotificationObject",
  NOTIFICATION_CHANGE = "NotificationChange",
  NOTIFICATION_TRIGGER= "NotificationTrigger",
  REQUIRED_ATTRIBUTE = "RequiredAttribute",
  BID_EVENT = "BidEvent",
  GABS_ACCOUNT = "GabsAccount",
  GABS_BATCH = "GabsBatch",
  GABS_REFUND_REQUEST = "GabsRefundRequest",
  AUCTION_COUNTER = "AuctionCounter",
}

export enum ESortOrderType {
  ASC = "ASC",
  DESC = "DESC",
  asc = "asc",
  desc = "desc"
}

export enum EItemSortType {
  RESERVE_PRICE = "RESERVE_PRICE",
  DATE = "DATE"
}

export enum EAuctionSortType {
  DATE = "DATE"
}

export enum EBidSortType {
  DATE = "DATE",
  AMOUNT = "AMOUNT"
}

export enum EMessageSortType {
  DATE = "DATE"
}

export enum EForumCommentSortType {
  DATE = "DATE"
}

export enum ENotificationSortType {
  DATE = "DATE"
}

export enum EUserSortType {
  DATE = "DATE"
}

export enum ETransactionSortType {
  DATE = "DATE",
  AMOUNT = "AMOUNT"
}

export enum ElasticsearchSortOption {
  CLOSEST_TO_ME = 'CLOSEST_TO_ME',
  DATE_LISTED_DESC = 'DATE_LISTED_DESC',
  DATE_LISTED_ASC = 'DATE_LISTED_ASC',
  TIME_UNTIL_SALE = 'TIME_UNTIL_SALE'
}

export enum ESocketEventCode {
  JOIN_BIDDING_ROOM = "e:1",
  CREATE_BID = "e:2",
  UPDATE_BID_AMOUNT = "e:3",
  JOIN_BIDDING_ROOM_CHAT = "e:4",
  CREATE_CHAT_MESSAGE = "e:5",
  BROADCAST_CHAT_MESSAGE = "e:6",
  POLL_PAID_TRANSACTION = "e:7",
  DELETE_BID = "e:8",
  CREATE_FORUM_COMMENT = "e:9",
  BROADCAST_FORUM_COMMENT = "e:10",
  RETRACT_BID = "e:11",
  RETRACTED_BID = "e:12",
  CREATE_NEW_MANUAL_BID_AMOUNT = "e:13",
  BROADCAST_NEW_MANUAL_BID_AMOUNT = "e:14",
  REFRESH_AFTER_WINNING = "e:15",
  BROADCAST_REFRESH_AFTER_WINNING = "e:16",
  // Emitted to a sealed-auction room when a new sealed bid is received.
  // Intentionally carries no bid amount or bidder identity — only signals
  // that the field now has N bids so the UI can show a count.
  SEALED_BID_ACCEPTED = "e:19",
  // Emitted to the bidder's private socket room with the final outcome of
  // their queued bid: { status: 'accepted' | 'rejected', bidId?, error? }.
  BID_RESULT = "e:20",
  // Emitted to everyone in a bid room when a bidder joins or leaves.
  // Payload: { count: number } — the current number of connected bidders.
  AUDIENCE_UPDATED = "e:21",
  // Emitted to the lot room when a lot is cancelled.
  // Payload: { itemId: string, reason: string, cancelledAt: string }
  LOT_CANCELLED = "e:22",
  // Floor bid events (hybrid floor + online bidding)
  CREATE_FLOOR_BID = "e:23",
  BROADCAST_FLOOR_BID = "e:24",
  BROADCAST_FLOOR_REASSIGNMENT = "e:26"
}

/** Sentinel ObjectId for the Floor Bid placeholder user document. */
export const FLOOR_BID_USER_ID = "000000000000000000000000";

export enum EProductStatus {
  DRAFT = "DRAFT",
  ACTIVE = "ACTIVE",
  INACTIVE = "INACTIVE",
  OUT_OF_STOCK = "OUT_OF_STOCK"
}

export enum EProductCondition {
  NEW = "NEW",
  USED = "USED",
  REFURBISHED = "REFURBISHED"
}

export enum EParticipationType {
  CITIZEN_ONLY = "CITIZEN_ONLY",
  EVERYONE = "EVERYONE"
}

/**
 * Where a livestreamed auction's video actually comes from.
 *
 * - EMBED: a third-party player URL (YouTube and friends), stored verbatim in `streamUrl`
 *   and rendered in an iframe. Providers document 20-60s of latency.
 * - MEDIA_SERVER: our own media server deployment. `streamKey` identifies the stream and the
 *   publish/playback URLs are derived from it, so nothing is typed by hand. The name is
 *   deliberately vendor- and protocol-neutral, because neither vendor nor protocol is what
 *   this field decides — see the `streamKey` field comment in models/auction-model.ts for the
 *   server actually in use and the mechanism it still needs.
 *
 * The intended audience is signed-in users only, with no anonymous tier, so HLS is a fallback
 * transport rather than a second tier for a crowd. Latency is not measured: the target is
 * sub-second over WebRTC, and that is a vendor figure until a glass-to-glass measurement
 * replaces it.
 *
 * Only the schema groundwork is built — neither the player nor publish authorisation exists
 * yet, and nothing on the media server enforces the audience rule above.
 *
 * Defaults to EMBED so auctions created before our own media server existed keep working
 * untouched.
 */
export enum EStreamProvider {
  EMBED = "embed",
  MEDIA_SERVER = "media_server"
}

export enum EIdentityNumberVerificationStatus {
  PENDING = "PENDING",
  VERIFIED = "VERIFIED",
  VERIFICATION_REJECTED = "VERIFICATION_REJECTED"
}

export enum EPaymentProvider {
  PAY_GATE = "PAY_GATE"
}

export enum ESectorType {
  GOVERNMENT = "GOVERNMENT",
  PRIVATE = "PRIVATE"
}

export enum EAttachmentType {
  FORM_GEN_60 = "FORM_GEN_60"
}

export enum EGenderType {
  MALE = "MALE",
  FEMALE = "FEMALE",
  MIXED = "MIXED"
}

export enum EAnimalSpecies {
  BOVINE = "BOVINE",
  EQUINE = "EQUINE",
  CAPRINE = "CAPRINE",
  OVINE = "OVINE",
  PORCINE = "PORCINE"
}

export enum EPushMessageReason {
  NOTIFY_USER_OF_UPCOMING_AUCTION = "NOTIFY_USER_OF_UPCOMING_AUCTION",
  NOTIFY_USER_OF_STARTING_AUCTION = "NOTIFY_USER_OF_STARTING_AUCTION",
  NOTIFY_USER_OF_SUCCESSFUL_RESERVE_PRICE_PAYMENT = "NOTIFY_USER_OF_SUCCESSFUL_RESERVE_PRICE_PAYMENT",
  NOTIFY_USER_OF_SUCCESSFUL_PURCHASE_PAYMENT = "NOTIFY_USER_OF_SUCCESSFUL_PURCHASE_PAYMENT",
  NOTIFY_USER_OF_SUCCESSFUL_REFUND = "NOTIFY_USER_OF_SUCCESSFUL_REFUND",
  NOTIFY_USER_OF_UNSUCCESSFUL_RESERVE_PRICE_PAYMENT = "NOTIFY_USER_OF_UNSUCCESSFUL_RESERVE_PRICE_PAYMENT",
  NOTIFY_USER_OF_UNSUCCESSFUL_PURCHASE_PAYMENT = "NOTIFY_USER_OF_UNSUCCESSFUL_PURCHASE_PAYMENT",
  NOTIFY_USER_OF_UNSUCCESSFUL_REFUND = "NOTIFY_USER_OF_UNSUCCESSFUL_REFUND",
  NOTIFY_USER_OF_FORUM_PARTICIPATION = "NOTIFY_USER_OF_FORUM_PARTICIPATION",
  NOTIFY_BUYER_OF_COLLECTION_OTP = "NOTIFY_BUYER_OF_COLLECTION_OTP",
  NOTIFY_BUYER_OF_COLLECTION_FORFEITED = "NOTIFY_BUYER_OF_COLLECTION_FORFEITED",
  NOTIFY_SELLER_OF_ITEM_COLLECTED = "NOTIFY_SELLER_OF_ITEM_COLLECTED"
}

export enum ECollectionStatus {
  AWAITING_COLLECTION = "AWAITING_COLLECTION",
  COLLECTED = "COLLECTED",
  DISPUTED = "DISPUTED",
  FORFEITED = "FORFEITED",
  RESOLVED = "RESOLVED"
}

export enum ERefundReason {
  NON_WINNER = "NON_WINNER",
  DISPUTE_RESOLVED = "DISPUTE_RESOLVED"
}

export type collectionStatus = `${ECollectionStatus}`;
export type refundReason = `${ERefundReason}`;

export interface SearchFilters {
  searchTerm?: string;
  distance?: {
    lat: number;
    lon: number;
    distance: string; // e.g., "10km"
  };
  sectorType?: string[];
  hasRegistrationFee?: boolean;
  participationType?: string[];
  timeRange?: {
    startTime?: Date;
    endTime?: Date;
  };
  lotStatus?: string[];
  isBeingLivestreamed?: boolean;
  from?: number;
  size?: number;
  sort?: string[];
}

// Common header and footer styling for consistency across all emails
const headerStyle = `
  background-color: #0056b3;
  color: white;
  padding: 20px;
  text-align: center;
`;

const footerStyle = `
  background-color: #f1f1f1;
  padding: 15px;
  text-align: center;
  font-size: 12px;
  margin-top: 20px;
  border-top: 1px solid #ddd;
`;

const bodyStyle = `
  font-family: Arial, sans-serif;
  max-width: 600px;
  margin: 0 auto;
  line-height: 1.6;
`;

const contentStyle = `
  padding: 20px;
  border: 1px solid #ddd;
  background-color: #f9f9f9;
`;

const linkStyle = `color: #0056b3; text-decoration: underline;`;
const buttonStyle = `
  display: inline-block;
  background-color: #0056b3;
  color: white;
  padding: 10px 20px;
  text-decoration: none;
  border-radius: 4px;
  margin: 15px 0;
  font-weight: bold;
`;

export const welcomeBidderEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Welcome to Botswana Government Auction Platform</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Welcome New Bidder</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are delighted to have you as a member of our auction platform. Here, you can participate in various government auctions, bid on items, and much more.</p>
        <p>Feel free to explore and start bidding!</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const welcomeAuctionApproverEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Welcome to Botswana Government Auction Platform</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Welcome Auction Approver</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>Welcome to the Botswana Government Auction Platform. You have been appointed as an Auction Approver, which grants you the authority to review and approve auctions before they go live on our platform.</p>
        <p>As an Auction Approver, you play a crucial role in maintaining the quality and integrity of our auctions. You will be responsible for:</p>
        <ul style="margin-left: 20px;">
          <li>Reviewing auction details and specifications</li>
          <li>Verifying item descriptions and documentation</li>
          <li>Ensuring compliance with platform guidelines</li>
          <li>Approving or requesting changes to auction listings</li>
        </ul>
        <p>Your commitment to thorough review helps ensure transparency and fairness in our government auction process.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const welcomeSellerEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Welcome to Botswana Government Auction Platform</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Welcome Seller</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>Welcome to the Botswana Government Auction Platform. As a registered seller, you can now create and manage government auction listings on our platform.</p>
        <p>You can:</p>
        <ul style="margin-left: 20px;">
          <li>Create auction listings</li>
          <li>Upload item images and documentation</li>
          <li>Track bidding activities</li>
          <li>Manage auction approvers</li>
        </ul>
        <p>Our support team is here to help if you need any assistance.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const passwordResetTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Password Reset Request</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Password Reset Request</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We received a request to reset your password. Please click the button below to set a new password:</p>
        <div style="text-align: center;">
          <a href="[ResetLink]" style="${buttonStyle}">Reset Password</a>
        </div>
        <p>If you did not request a password reset, please ignore this email or contact our support team immediately if you believe your account may be at risk.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const reservePricePaymentTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Reserve Price Payment Successful</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Reserve Price Payment Successful</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that your reserve price payment for the auction item <strong>"[ItemName]"</strong> has been successfully processed.</p>
        <p>Thank you for your payment. You are now eligible to bid on this item.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const purchasePaymentTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Purchase Payment Successful</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Purchase Payment Successful</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that your payment for the auction item <strong>"[ItemName]"</strong> has been successfully processed.</p>
        <p>Thank you for your purchase. The item will be shipped to you soon.</p>
        <p>Transaction Details:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
          <tr style="background-color: #e6e6e6;">
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Item</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Payment Date</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Receipt Number</th>
          </tr>
          <tr>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[ItemName]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[PaymentDate]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[ReceiptNumber]</td>
          </tr>
        </table>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const refundTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Refund Processed Successfully</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Refund Processed Successfully</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that your refund for the auction item <strong>"[ItemName]"</strong> has been successfully processed.</p>
        <p>The refunded amount has been credited to your account.</p>
        <p>Refund Details:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
          <tr style="background-color: #e6e6e6;">
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Item</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Refund Amount</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Refund Date</th>
          </tr>
          <tr>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[ItemName]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[RefundAmount]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[RefundDate]</td>
          </tr>
        </table>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const addedToForumTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Added to Auction Forum</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Added to Auction Forum</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>You have been added to the auction forum for <strong>"[AuctionName]"</strong>. You can now participate in discussions, ask questions, and stay updated with the latest updates.</p>
        <div style="text-align: center;">
          <a href="[ForumLink]" style="${buttonStyle}">Access Forum</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const winningBidderTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Congratulations! You are the Winning Bidder</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Congratulations! You are the Winning Bidder</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are excited to inform you that you are the winning bidder for the auction item <strong>"[ItemName]"</strong>.</p>
        <p>Winning Bid Details:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
          <tr style="background-color: #e6e6e6;">
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Item</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Your Winning Bid</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Payment Deadline</th>
          </tr>
          <tr>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[ItemName]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[WinningBid]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[PaymentDeadline]</td>
          </tr>
        </table>
        <p>Please proceed with the payment to complete your purchase.</p>
        <div style="text-align: center;">
          <a href="[PaymentLink]" style="${buttonStyle}">Complete Payment</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const reservePricePaymentFailedTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Reserve Price Payment Failed</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Reserve Price Payment Failed</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We regret to inform you that your reserve price payment for the auction item <strong>"[ItemName]"</strong> was unsuccessful.</p>
        <p>Please try again or contact our support team if you need assistance.</p>
        <div style="text-align: center;">
          <a href="[RetryPaymentLink]" style="${buttonStyle}">Retry Payment</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const purchasePaymentFailedTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Purchase Payment Failed</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Purchase Payment Failed</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We regret to inform you that your payment for the auction item <strong>"[ItemName]"</strong> was unsuccessful.</p>
        <p>Please try again or contact our support team if you need assistance.</p>
        <div style="text-align: center;">
          <a href="[RetryPaymentLink]" style="${buttonStyle}">Retry Payment</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const upcomingAuctionTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Upcoming Auction Notification</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Upcoming Auction Notification</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are excited to inform you about an upcoming auction: <strong>"[AuctionName]"</strong>.</p>
        <p>Auction Details:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
          <tr style="background-color: #e6e6e6;">
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Auction Name</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">Start Date</th>
            <th style="padding: 8px; text-align: left; border: 1px solid #ddd;">End Date</th>
          </tr>
          <tr>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[AuctionName]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[StartDate]</td>
            <td style="padding: 8px; text-align: left; border: 1px solid #ddd;">[EndDate]</td>
          </tr>
        </table>
        <p>Don't miss the opportunity to participate and bid on amazing items!</p>
        <div style="text-align: center;">
          <a href="[AuctionLink]" style="${buttonStyle}">View Auction</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const auctionStartedTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Auction Started Notification</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Auction Started</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that the auction <strong>"[AuctionName]"</strong> has started.</p>
        <p>You can now start bidding on your favorite items. The auction will end on <strong>[EndDate]</strong>.</p>
        <div style="text-align: center;">
          <a href="[AuctionLink]" style="${buttonStyle}">Start Bidding Now</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const auctionEndedTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Auction Ended Notification</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Auction Ended</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that the auction <strong>"[AuctionName]"</strong> has ended.</p>
        <p>Thank you for your participation. If you have won any items, you will receive further instructions via email.</p>
        <div style="text-align: center;">
          <a href="[ResultsLink]" style="${buttonStyle}">View Auction Results</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const refundFailedTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Refund Failed</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Refund Failed</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We regret to inform you that the refund process for the auction item <strong>[ItemName]</strong> has failed.</p>
        <p>Please contact our support team for assistance and further information.</p>
        <div style="text-align: center;">
          <a href="mailto:support@auction.gov.bw" style="${buttonStyle}">Contact Support</a>
        </div>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const keeperIDVerificationTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>BAITS Keeper ID Verification</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Keeper ID Verification</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>Your One-Time Password (OTP) for Keeper ID verification is:</p>
        <div style="text-align: center; margin: 25px 0; padding: 15px; background-color: #e6f7ff; border: 1px solid #91d5ff; border-radius: 4px;">
          <h2 style="margin: 0; color: #0056b3; letter-spacing: 5px;">[otp]</h2>
        </div>
        <p>Please enter this OTP on the verification page to complete your verification process.</p>
        <p>If you did not request this, please ignore this email or contact our support team immediately.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const nationalIDVerificationSuccessTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Omang Verification Successful</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Omang Verification Successful</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that your Omang verification has been successfully completed. Your identity has been confirmed, and you now have full access to all features of the Botswana Government Auction Platform.</p>
        <div style="text-align: center; margin: 20px 0;">
          <div style="display: inline-block; background-color: #f0f9eb; border-radius: 50%; width: 80px; height: 80px; line-height: 80px; text-align: center; border: 2px solid #52c41a;">
            <span style="color: #52c41a; font-size: 40px;">✓</span>
          </div>
        </div>
        <p>With your verified account, you can:</p>
        <ul style="margin-left: 20px;">
          <li>Participate in government auctions</li>
          <li>Bid on items of interest</li>
          <li>Access secure payment options</li>
        </ul>
        <p>If you have any questions or need further assistance, please feel free to contact our support team.</p>
        <p>Thank you for completing the verification process. We look forward to your active participation on our platform.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const nationalIDVerificationSuccessSMSTemplate = `
  Your Omang verification is successful! You now have full access to the Botswana Government Auction Platform. Participate in auctions, bid on items, and enjoy secure payments. Contact support if you need help. Thank you!

  - Botswana Govt Auction Team
`;

export const nameMismatchWithNationalIDSMSTemplate = `
We found a name mismatch between your account and the Omang provided. Please update your details or contact support for assistance. Thank you!

- Botswana Govt Auction Team
`;

export const invalidNationalIDSMSTemplate = `
The Omang you provided is invalid. Please resubmit your valid Omang number. Contact support if you need assistance. Thank you!

- Botswana Govt Auction Team
`;

export const nationalIDVerificationIssuesSMSTemplate = `
We are currently experiencing issues with Omang verification. We are working to resolve this and will notify you once verification is completed. Thank you for your patience!

- Botswana Govt Auction Team
`;

export const companyRegistrationVerificationSuccessTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Company Registration Number Verification Successful</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Company Registration Verification Successful</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that your Company Registration Number verification has been successfully completed. Your company details have been confirmed, and you now have full access to all features of the Botswana Government Auction Platform.</p>
        <div style="text-align: center; margin: 20px 0;">
          <div style="display: inline-block; background-color: #f0f9eb; border-radius: 50%; width: 80px; height: 80px; line-height: 80px; text-align: center; border: 2px solid #52c41a;">
            <span style="color: #52c41a; font-size: 40px;">✓</span>
          </div>
        </div>
        <p>With your verified account, you can:</p>
        <ul style="margin-left: 20px;">
          <li>Participate in government auctions</li>
          <li>Bid on items of interest</li>
          <li>Create and manage auction listings (if applicable)</li>
          <li>Access secure payment options</li>
        </ul>
        <p>If you have any questions or need further assistance, please feel free to contact our support team.</p>
        <p>Thank you for completing the verification process. We look forward to your active participation on our platform.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const invalidCompanyRegistrationTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Invalid Company Registration Number</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Invalid Company Registration</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>The Company Registration Number you provided is invalid. Please verify and resubmit your correct Company Registration Number details.</p>
        <div style="text-align: center; margin: 20px 0;">
          <div style="display: inline-block; background-color: #fff2f0; border-radius: 50%; width: 80px; height: 80px; line-height: 80px; text-align: center; border: 2px solid #f5222d;">
            <span style="color: #f5222d; font-size: 40px;">✗</span>
          </div>
        </div>
        <p>If you need assistance, feel free to contact our support team.</p>
        <div style="text-align: center;">
          <a href="[RetryVerificationLink]" style="${buttonStyle}">Retry Verification</a>
        </div>
        <p>Thank you for your understanding.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const companyRegistrationVerificationIssuesTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Temporary Issues with Company Registration Number Verification</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Verification System Maintenance</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are currently experiencing issues with Company Registration Number verification. Rest assured, we are working to resolve this and will notify you once verification is completed.</p>
        <div style="text-align: center; margin: 20px 0;">
          <div style="display: inline-block; background-color: #fffbe6; border-radius: 50%; width: 80px; height: 80px; line-height: 80px; text-align: center; border: 2px solid #faad14;">
            <span style="color: #faad14; font-size: 40px;">!</span>
          </div>
        </div>
        <p>Thank you for your patience and understanding. We will contact you as soon as our systems are back to normal operation.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const auctionApprovalReminderEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Pending Auctions for Approval</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Pending Auctions for Approval</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>This is a reminder that there are auctions awaiting your approval on the Botswana Government Auction Platform.</p>
        <p>As an Auction Approver, your role is essential in ensuring that all auctions meet the necessary guidelines before they go live.</p>
        <div style="background-color: #e6f7ff; border: 1px solid #91d5ff; border-radius: 4px; padding: 15px; margin: 20px 0;">
          <p style="margin: 0; font-weight: bold;">Pending Approvals: <span style="color: #0056b3;">[AuctionCount] auctions</span></p>
        </div>
        <p>Please log in to the platform to review and approve the pending auctions.</p>
        <div style="text-align: center;">
          <a href="[ApprovalLink]" style="${buttonStyle}">Review Pending Auctions</a>
        </div>
        <p>Thank you for your attention to this matter.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const auctionRejectedEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Auction Listing Rejected</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Auction Listing Rejected</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We regret to inform you that your auction listing, <strong>"[AuctionTitle]"</strong>, has been rejected by the Auction Approver on the Botswana Government Auction Platform.</p>
        <div style="background-color: #fff2f0; border: 1px solid #ffccc7; border-radius: 4px; padding: 15px; margin: 20px 0;">
          <p style="margin: 0 0 10px 0; font-weight: bold;">Reason for Rejection:</p>
          <p style="margin: 0;">[RejectionReason]</p>
        </div>
        <p>To proceed, please review the provided feedback and make the necessary adjustments before resubmitting your auction for approval.</p>
        <div style="text-align: center;">
          <a href="[EditAuctionLink]" style="${buttonStyle}">Edit and Resubmit Auction</a>
        </div>
        <p>If you have any questions or need assistance, feel free to contact our support team.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const allotmentSuccessEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Allotment Successful</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Allotment Confirmation</h2>
      </header>
      
      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>We are pleased to inform you that your bid for <strong>"[ItemTitle]"</strong> on the Botswana Government Auction Platform has been successfully allotted.</p>

        <div style="background-color: #f6ffed; border: 1px solid #b7eb8f; border-radius: 4px; padding: 15px; margin: 20px 0;">
          <p style="margin: 0 0 10px 0; font-weight: bold;">Allotment Details:</p>
          <ul style="margin: 0; padding-left: 20px;">
            <li><strong>Item:</strong> [ItemTitle]</li>
            <li><strong>Allocated Amount:</strong> [AllocatedAmount]</li>
            <li><strong>Bid ID:</strong> [BidId]</li>
            <li><strong>Allotment Date:</strong> [AllotmentDate]</li>
          </ul>
        </div>

        <p>Please go to your account to view the full details of your allocation and next steps regarding payment and settlement.</p>

        <p>Thank you for participating in the auction.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>

      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const collectionOtpEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Your Collection Code</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>Item Collection Instructions</h2>
      </header>

      <div style="${contentStyle}">
        <p>Dear [UserName],</p>
        <p>Your purchase of <strong>"[ItemName]"</strong> has been confirmed. Please use the collection code below when you arrive to collect your item.</p>

        <div style="background-color: #f6ffed; border: 2px solid #52c41a; border-radius: 8px; padding: 20px; margin: 20px 0; text-align: center;">
          <p style="margin: 0 0 8px 0; font-size: 14px; color: #666;">Your Collection Code</p>
          <p style="margin: 0; font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #1a1a1a;">[OtpCode]</p>
        </div>

        <p><strong>Collection Window:</strong></p>
        <ul style="margin-left: 20px;">
          <li>You may collect on any working day (Monday–Friday) up to and including <strong>[Deadline]</strong></li>
          <li>Collection hours: <strong>[StartTime] – [EndTime]</strong></li>
        </ul>

        <p style="color: #cf1322;"><strong>Important:</strong> If you do not collect your item by the deadline, you will forfeit the item and no refund will be issued.</p>

        <p>Please present this code to the seller at the time of collection. Keep it private — do not share it with anyone.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>

      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;

export const auctionInviteEmailTemplate = `
  <!DOCTYPE html>
  <html>
  <head>
    <title>Invitation to Bid</title>
  </head>
  <body style="${bodyStyle}">
    <div>
      <header style="${headerStyle}">
        <h1>Botswana Government Auction Platform</h1>
        <h2>You've Been Invited to Bid</h2>
      </header>
      <div style="${contentStyle}">
        <p>Dear Bidder,</p>
        <p>You have been personally invited to participate in the following auction:</p>
        <div style="background-color: #f0f7ff; border: 1px solid #bcd5f5; border-radius: 4px; padding: 15px; margin: 20px 0;">
          <p style="margin: 0; font-weight: bold; font-size: 16px;">[AuctionTitle]</p>
        </div>
        <p>To participate, create an account using this email address. You will be automatically added to the invited bidders list once registered.</p>
        <div style="text-align: center; margin: 30px 0;">
          <a href="[RegisterLink]" style="${buttonStyle}">Create Your Account</a>
        </div>
        <p>If you already have an account, please log in — this auction will appear in your invited auctions.</p>
        <p>Best regards,</p>
        <p>The Botswana Government Auction Platform Team</p>
      </div>
      <footer style="${footerStyle}">
        <p>&copy; 2025 Botswana Government Auction Platform. All rights reserved.</p>
        <p>This is an official communication from the Government of Botswana.</p>
      </footer>
    </div>
  </body>
  </html>
`;
