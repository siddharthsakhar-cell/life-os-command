import path from 'node:path';
import dotenv from 'dotenv';

// Resolve serverRoot & workspaceRoot whether running via tsx (server/src) or node (server/dist)
export const serverRoot = path.resolve(__dirname, '..');
export const workspaceRoot = path.resolve(serverRoot, '..');

dotenv.config({ path: path.join(workspaceRoot, '.env') });
dotenv.config({ path: path.join(serverRoot, '.env') });

export const dataDir = path.join(workspaceRoot, 'data');
export const dbPath = path.join(dataDir, 'command-os.sqlite');
export const vapidPath = path.join(dataDir, 'vapid.json');
export const clientDistDir = path.join(workspaceRoot, 'client', 'dist');

export const config = {
  port: Number(process.env.PORT || 4000),
  appOrigin: (process.env.APP_ORIGIN || 'http://localhost:5175').replace(/\/+$/, ''),
  serverOrigin: (process.env.SERVER_ORIGIN || `http://localhost:${process.env.PORT || 4000}`).replace(/\/+$/, ''),
  sessionSecret: process.env.SESSION_SECRET || 'dev-command-os-session-secret-change-in-prod',
  mcpOauthSecret: process.env.MCP_OAUTH_SECRET || 'dev-command-os-mcp-oauth-secret-change-in-prod',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  googleRedirectUri:
    process.env.GOOGLE_REDIRECT_URI ||
    `http://localhost:${process.env.PORT || 4000}/api/auth/google/callback`,
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  dropboxAppKey: process.env.DROPBOX_APP_KEY || '',
  dropboxAppSecret: process.env.DROPBOX_APP_SECRET || '',
  dropboxRedirectUri:
    process.env.DROPBOX_REDIRECT_URI ||
    `http://localhost:${process.env.PORT || 4000}/api/integrations/dropbox/callback`,
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:admin@example.com',
  orderWebhookSecret: process.env.ORDER_WEBHOOK_SECRET || 'dev-webhook-secret',
  gimicoDefaultUrl: process.env.GIMICO_DEFAULT_URL || '',
  whatsappVerifyToken: process.env.WHATSAPP_VERIFY_TOKEN || 'lifeos-wa-verify-dev',
  whatsappAppSecret: process.env.WHATSAPP_APP_SECRET || '',
  whatsappAccessToken: process.env.WHATSAPP_ACCESS_TOKEN || '',
  whatsappPhoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || '',
  whatsappAllowedNumbers: (process.env.WHATSAPP_ALLOWED_NUMBERS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  gimicoLocalAiUrl: process.env.GIMICO_LOCAL_AI_URL || 'http://localhost:11434/api/chat',
  gimicoLocalAiModel: process.env.GIMICO_LOCAL_AI_MODEL || 'qwen2.5:7b',
  gimicoGeminiModel: process.env.GIMICO_GEMINI_MODEL || 'gemini-2.5-flash',
  nodeEnv: process.env.NODE_ENV || 'development',
};

export const DEMO_OWNER_ID = 'demo-owner';
export const SESSION_COOKIE_NAME = 'pco_session';
