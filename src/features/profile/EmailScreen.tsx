import { redirect } from "next/navigation";
import { localDemoEnabled } from "@/lib/supabase/config";
import { readAccount } from "./session";
import { webTelegramEnabled } from "@/lib/telegram/config.server";
import { EmailForm } from "./EmailForm";
import { authDestination, type AuthMode, type AuthQuery } from "./auth-paths";
import "./auth.css";
import { readRegistrationDocuments } from './registration-documents.server';
import {RecoveryForm} from './RecoveryForm';
import {verifiedRecovery} from './recovery.server';
import {recoveryError} from './recovery';

export async function EmailScreen({ mode, query }: { mode: AuthMode; query: AuthQuery }) {
  const next = authDestination(query.next);
  const reauth = ["/mini/link","/profile/telegram"].includes(next);
  if ((mode === "login" || mode === "register") && !(mode === "login" && reauth) && await readAccount()) redirect(next);
  const code = typeof query.code === "string" && /^[\w.-]{8,1024}$/.test(query.code) ? query.code : undefined;
  if(mode==='recover'&&!localDemoEnabled()){
    const tokenHash=typeof query.token_hash==='string'&&/^[a-zA-Z0-9_-]{32,256}$/.test(query.token_hash)?query.token_hash:undefined;
    const hasInput=Boolean(query.token_hash||query.code);
    const proof=!hasInput&&query.verified==='1'?await verifiedRecovery():null;
    const temporary=Boolean(proof&&'unavailable' in proof);
    const verified=Boolean(proof&&!temporary);
    const invalid=query.error||query.error_code||query.type&&query.type!=='recovery'||hasInput&&!tokenHash&&!code;
    return <RecoveryForm next={next} tokenHash={tokenHash} code={code} flowId={query.sb_flow_id} verified={verified} temporary={temporary}
      invalid={temporary?recoveryError('unavailable'):invalid?recoveryError(query.error_code):!hasInput&&!verified?recoveryError(query.verified?'session':'invalid'):undefined} />;
  }
  const localProof = localDemoEnabled() && typeof query.local_proof === "string" && /^[a-zA-Z0-9_-]{32,256}$/.test(query.local_proof) ? query.local_proof : undefined;
  return <EmailForm disconnected={query.disconnected==='email'||query.disconnected==='telegram'?query.disconnected:undefined} documents={mode === 'register'||mode==='login' ? await readRegistrationDocuments() : null} miniAvailable={webTelegramEnabled() && !reauth} telegramError={query.telegram === "error"} localProof={localProof} mode={mode} next={next} code={code}
    flowId={typeof query.sb_flow_id === "string" ? query.sb_flow_id.slice(0, 65) : undefined} recovered={mode === "login" && query.success === "recovered"}
    demo={localDemoEnabled()} invalidLink={Boolean(query.error || query.error_code || query.code && !code)} />;
}
