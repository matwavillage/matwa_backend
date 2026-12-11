import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import axios from "axios";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let isFirebaseInitialized = false;

const loadServiceAccount = () => {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
    } catch (error) {
      console.error("Failed to parse FIREBASE_SERVICE_ACCOUNT:", error.message);
    }
  }

  const candidatePaths = [
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH,
    path.join(__dirname, "../firebase-service-account.json"),
    path.join(process.cwd(), "firebase-service-account.json"),
    path.join(__dirname, "../serviceAccountKey.json"),
    path.join(process.cwd(), "serviceAccountKey.json"),
  ].filter(Boolean);

  for (const filePath of candidatePaths) {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(process.cwd(), filePath);

    if (fs.existsSync(resolved)) {
      try {
        return JSON.parse(fs.readFileSync(resolved, "utf8"));
      } catch (error) {
        console.error(`Error reading Firebase service account at ${resolved}:`, error.message);
      }
    }
  }

  return null;
};

try {
  const serviceAccount = loadServiceAccount();
  if (serviceAccount && serviceAccount.project_id && serviceAccount.private_key) {
    if (!getApps().length) {
      initializeApp({
        credential: cert(serviceAccount),
      });
    }
    isFirebaseInitialized = true;
    console.log(`Firebase Admin initialized (${serviceAccount.project_id})`);
  } else if (process.env.FIREBASE_PROJECT_ID) {
    if (!getApps().length) {
      initializeApp({
        projectId: process.env.FIREBASE_PROJECT_ID,
      });
    }
    isFirebaseInitialized = true;
  }
} catch (error) {
  console.error("Firebase Initialization Error:", error.message);
}

export const isFirebaseReady = () => isFirebaseInitialized;

export const normalizePhoneForCompare = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
};

export const formatE164Phone = (phone) => {
  const cleaned = String(phone || "").replace(/[\s-]/g, "").trim();
  if (!cleaned) return "";
  if (cleaned.startsWith("+")) return cleaned;
  if (cleaned.length === 10) return `+91${cleaned}`;
  return `+${cleaned}`;
};

export const verifyFirebasePhoneToken = async (idToken) => {
  if (!isFirebaseInitialized) {
    throw new Error("Firebase Admin is not initialized.");
  }
  if (!idToken) {
    throw new Error("Firebase ID token is required.");
  }

  const decoded = await getAuth().verifyIdToken(String(idToken).trim());
  if (!decoded.phone_number) {
    throw new Error("Firebase token does not contain a verified phone number.");
  }

  return {
    uid: decoded.uid,
    phoneNumber: decoded.phone_number,
  };
};

export const sendFirebasePhoneOtp = async ({ to, recaptchaToken }) => {
  const e164Phone = formatE164Phone(to);
  if (!e164Phone) {
    throw new Error("Mobile number is required for Firebase Phone OTP.");
  }

  if (process.env.FIREBASE_WEB_API_KEY && recaptchaToken) {
    const response = await axios.post(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendVerificationCode?key=${process.env.FIREBASE_WEB_API_KEY}`,
      {
        phoneNumber: e164Phone,
        recaptchaToken,
      }
    );

    return {
      sent: true,
      provider: "firebase_identity_toolkit",
      sessionInfo: response.data.sessionInfo,
      phoneNumber: e164Phone,
    };
  }

  return {
    sent: false,
    provider: "firebase_client_sdk",
    phoneNumber: e164Phone,
  };
};

export const verifyFirebaseSessionOtp = async ({ sessionInfo, otp }) => {
  if (!process.env.FIREBASE_WEB_API_KEY) {
    throw new Error("FIREBASE_WEB_API_KEY is not configured.");
  }
  if (!sessionInfo || !otp) {
    throw new Error("Firebase sessionInfo and OTP are required.");
  }

  const response = await axios.post(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPhoneNumber?key=${process.env.FIREBASE_WEB_API_KEY}`,
    {
      sessionInfo,
      code: String(otp).trim(),
    }
  );

  return {
    phoneNumber: response.data.phoneNumber,
    idToken: response.data.idToken,
    localId: response.data.localId,
  };
};
