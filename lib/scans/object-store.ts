import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { objectStorageConfig } from "./config";
import { decryptJson, encryptJson } from "./crypto";
import type { ScanCredentials } from "./types";

let client: S3Client | undefined;
let publicSigningClient: S3Client | undefined;

function storage() {
  const config = objectStorageConfig();
  if (!client) {
    client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }
  return { client, bucket: config.bucket };
}

export async function putArtifact(key: string, body: Buffer, contentType: string): Promise<void> {
  const target = storage();
  await target.client.send(
    new PutObjectCommand({
      Bucket: target.bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      ServerSideEncryption: process.env.S3_DISABLE_SERVER_ENCRYPTION === "true" ? undefined : "AES256",
    }),
  );
}

export async function putCredentials(scanId: string, credentials: ScanCredentials): Promise<string> {
  const key = `private/scans/${scanId}/credentials.bin`;
  await putArtifact(key, encryptJson(credentials), "application/octet-stream");
  return key;
}

export async function getCredentials(key: string): Promise<ScanCredentials> {
  const target = storage();
  const response = await target.client.send(new GetObjectCommand({ Bucket: target.bucket, Key: key }));
  if (!response.Body) throw new Error("Credential secret is empty");
  const bytes = Buffer.from(await response.Body.transformToByteArray());
  return decryptJson<ScanCredentials>(bytes);
}

export async function getArtifactBytes(key: string): Promise<{ bytes: Buffer; contentType?: string }> {
  const target = storage();
  const response = await target.client.send(new GetObjectCommand({ Bucket: target.bucket, Key: key }));
  if (!response.Body) throw new Error("Artifact is empty");
  return {
    bytes: Buffer.from(await response.Body.transformToByteArray()),
    contentType: response.ContentType,
  };
}

export async function deleteArtifact(key: string): Promise<void> {
  const target = storage();
  await target.client.send(new DeleteObjectCommand({ Bucket: target.bucket, Key: key }));
}

export async function signedArtifactUrl(key: string): Promise<string> {
  const target = storage();
  const config = objectStorageConfig();
  if (!publicSigningClient) {
    publicSigningClient = new S3Client({
      endpoint: config.publicEndpoint,
      region: config.region,
      forcePathStyle: config.forcePathStyle,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }
  return getSignedUrl(publicSigningClient, new GetObjectCommand({ Bucket: target.bucket, Key: key }), { expiresIn: 604_800 });
}
