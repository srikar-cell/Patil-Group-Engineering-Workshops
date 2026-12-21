const {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand
} = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

let cachedClient = null;
let cachedRegion = null;
const resolvedBucketRegions = new Map();

function isS3Configured() {
    const bucket = (process.env.S3_BUCKET_NAME || "").trim();
    const region = (process.env.AWS_REGION || "").trim();
    return Boolean(bucket && region);
}

function getBucketName() {
    return (process.env.S3_BUCKET_NAME || "").trim();
}

function getEffectiveRegion(bucketName) {
    const configured = (process.env.AWS_REGION || "").trim();
    if (bucketName && resolvedBucketRegions.has(bucketName)) {
        return resolvedBucketRegions.get(bucketName);
    }
    return configured;
}

function getS3Client(explicitRegion) {
    const bucket = getBucketName();
    const region = (explicitRegion || getEffectiveRegion(bucket) || "").trim();
    if (!region) {
        throw new Error("AWS_REGION is required when S3 is enabled");
    }
    if (!cachedClient || cachedRegion !== region) {
        cachedClient = new S3Client({
            region,
            followRegionRedirects: true
        });
        cachedRegion = region;
    }
    return cachedClient;
}

function getKeyPrefix() {
    const raw = (process.env.S3_KEY_PREFIX || "documents/").trim().replace(/^\/+/, "");
    return raw && !raw.endsWith("/") ? `${raw}/` : raw;
}

function getPresignedExpirySeconds() {
    const parsed = Number(process.env.S3_PRESIGNED_URL_EXPIRES);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 3600;
}

function isS3ObjectKey(fileUrl) {
    if (!fileUrl || typeof fileUrl !== "string") return false;
    return !fileUrl.startsWith("/") && !/^https?:\/\//i.test(fileUrl);
}

async function sendWithRegionFallback(Bucket, createCommand) {
    const client = getS3Client();
    try {
        return await client.send(createCommand());
    } catch (error) {
        const headerRegion =
            error?.$response?.headers?.["x-amz-bucket-region"] ||
            error?.BucketRegion;
        if (headerRegion && headerRegion !== cachedRegion) {
            resolvedBucketRegions.set(Bucket, headerRegion);
            const regionalClient = getS3Client(headerRegion);
            return await regionalClient.send(createCommand());
        }
        throw error;
    }
}

async function uploadDocumentToS3({ buffer, mimeType, storedName }) {
    const Bucket = getBucketName();
    const Key = `${getKeyPrefix()}${storedName}`;
    const kmsKeyId = (process.env.S3_KMS_KEY_ID || "").trim();

    const params = {
        Bucket,
        Key,
        Body: buffer,
        ContentType: mimeType
    };

    if (kmsKeyId) {
        params.ServerSideEncryption = "aws:kms";
        params.SSEKMSKeyId = kmsKeyId;
    } else {
        params.ServerSideEncryption = "AES256";
    }

    await sendWithRegionFallback(Bucket, () => new PutObjectCommand(params));
    return Key;
}

async function getPresignedDocumentUrl(key) {
    if (!isS3Configured() || !isS3ObjectKey(key)) {
        return key;
    }
    const Bucket = getBucketName();
    const client = getS3Client();
    const command = new GetObjectCommand({ Bucket, Key: key });
    return getSignedUrl(client, command, { expiresIn: getPresignedExpirySeconds() });
}

async function deleteDocumentFromS3(key) {
    if (!isS3Configured() || !isS3ObjectKey(key)) {
        return;
    }
    const Bucket = getBucketName();
    await sendWithRegionFallback(Bucket, () => new DeleteObjectCommand({ Bucket, Key: key }));
}

module.exports = {
    isS3Configured,
    isS3ObjectKey,
    getS3Client,
    uploadDocumentToS3,
    getPresignedDocumentUrl,
    deleteDocumentFromS3
};
