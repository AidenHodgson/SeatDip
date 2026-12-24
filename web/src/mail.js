// Instant email straight from the Worker: a tiny SMTP client talking to Gmail on port 465
// (TLS) through Cloudflare's TCP sockets. Used for sign-in codes and links, which can't wait
// for the GitHub email job. Needs the SMTP_USER and SMTP_PASSWORD secrets (same Gmail app
// password the checker uses). Returns false on any problem so callers can fall back to the outbox.
import { connect } from "cloudflare:sockets";

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (s) => btoa(String.fromCharCode(...enc.encode(s)));
const wrap = (s) => s.replace(/.{1,76}/g, "$&\r\n");

export function mailEnabled(env) {
  return !!(env.SMTP_USER && env.SMTP_PASSWORD);
}

export async function sendMail(env, to, subject, html, text) {
  if (!mailEnabled(env)) return false;
  const user = env.SMTP_USER.trim();
  const pass = env.SMTP_PASSWORD.replace(/[^A-Za-z0-9]/g, "");
  let sock;
  try {
    sock = connect({ hostname: "smtp.gmail.com", port: 465 }, { secureTransport: "on" });
    const reader = sock.readable.getReader();
    const writer = sock.writable.getWriter();
    let buf = "";
    const reply = async () => {
      for (;;) {
        const lines = buf.split("\r\n");
        const done = lines.findIndex((l) => /^\d{3} /.test(l));
        if (done >= 0) {
          const code = Number(lines[done].slice(0, 3));
          buf = lines.slice(done + 1).join("\r\n");
          return code;
        }
        const { value, done: closed } = await reader.read();
        if (closed) throw new Error("connection closed");
        buf += dec.decode(value);
      }
    };
    const cmd = async (line, ok) => {
      await writer.write(enc.encode(line + "\r\n"));
      const code = await reply();
      if (!ok.includes(code)) throw new Error(`${line.split(" ")[0]} -> ${code}`);
    };
    if ((await reply()) !== 220) throw new Error("no greeting");
    await cmd("EHLO seatdip", [250]);
    await cmd(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, [235]);
    await cmd(`MAIL FROM:<${user}>`, [250]);
    await cmd(`RCPT TO:<${to}>`, [250, 251]);
    await cmd("DATA", [354]);
    const boundary = "sd" + crypto.randomUUID().replace(/-/g, "");
    const msg = [
      `From: Seatdip <${user}>`,
      // Replies go to the seatdip.com address, which Cloudflare Email Routing forwards to Aiden
      "Reply-To: Seatdip <alerts@seatdip.com>",
      `To: <${to}>`,
      `Subject: =?UTF-8?B?${b64(subject)}?=`,
      `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
      `Message-ID: <${crypto.randomUUID()}@seatdip>`,
      "MIME-Version: 1.0",
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`, "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64", "", wrap(b64(text)),
      `--${boundary}`, "Content-Type: text/html; charset=utf-8", "Content-Transfer-Encoding: base64", "", wrap(b64(html)),
      `--${boundary}--`, "",
    ].join("\r\n");
    await writer.write(enc.encode(msg + "\r\n.\r\n"));
    if ((await reply()) !== 250) throw new Error("message refused");
    await writer.write(enc.encode("QUIT\r\n")).catch(() => {});
    return true;
  } catch (e) {
    console.log("smtp failed:", String(e).slice(0, 200));
    return false;
  } finally {
    try { await sock?.close(); } catch {}
  }
}

// ---------- the two emails that need to be fast ----------

function shell(preheader, title, inner) {
  return `<!doctype html><html><body style="margin:0;background:#f6f6f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1c1c1e">
<span style="display:none">${preheader}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" style="max-width:520px" cellpadding="0" cellspacing="0">
<tr><td style="font-weight:800;font-size:18px;padding-bottom:14px">Seatdip</td></tr>
<tr><td style="background:#fff;border:1px solid #e4e4e0;border-radius:16px;padding:24px">
<div style="font-size:22px;font-weight:800;margin-bottom:10px">${title}</div>${inner}</td></tr>
<tr><td style="color:#6b6b70;font-size:12px;padding-top:14px">Seatdip: free flight sale alerts.</td></tr>
</table></td></tr></table></body></html>`;
}

export function codeEmail(name, code) {
  return {
    subject: `${code} is your Seatdip code`,
    html: shell(`Your sign-in code is ${code}.`, "Your sign-in code",
      `<p style="margin:0 0 12px">Hi ${name}, here's your code:</p>
       <div style="font-size:36px;font-weight:850;letter-spacing:.2em">${code}</div>
       <p style="color:#6b6b70;font-size:14px;margin:12px 0 0">It works for 15 minutes. Didn't ask for it? Ignore this; nobody can sign in without the code.</p>`),
    text: `Hi ${name},\n\nYour Seatdip sign-in code is ${code}. It works for 15 minutes.\n\nDidn't ask for it? Ignore this.`,
  };
}

export function linkEmail(name, link) {
  return {
    subject: "Your Seatdip link",
    html: shell("Here's the link to your Seatdip page.", "Here's your link.",
      `<p style="margin:0 0 16px">Hi ${name}, tap below to open your Seatdip page.</p>
       <a href="${link}" style="display:inline-block;background:#1c1c1e;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px">Open my page</a>
       <p style="color:#6b6b70;font-size:14px;margin:14px 0 0">It's your login, so don't share it. Didn't ask for this? You can ignore it.</p>`),
    text: `Hi ${name},\n\nHere's your Seatdip page. It's your login, so don't share it:\n${link}\n\nDidn't ask for this? You can ignore it.`,
  };
}

export function welcomeEmail(name, link, routes, origin) {
  return {
    subject: "Confirm your Seatdip account",
    html: shell("Tap to turn on your Seatdip alerts.", `Welcome, ${name}.`,
      `<p style="margin:0 0 16px">Tap below to confirm your email and turn on your alerts. Seatdip is already watching ${routes} routes from ${origin} for you.</p>
       <a href="${link}" style="display:inline-block;background:#1c1c1e;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:12px">Turn on my alerts</a>
       <p style="margin:18px 0 0"><b>What happens next</b></p>
       <ul style="padding-left:18px;margin:6px 0 0;color:#3a3a3e">
         <li>Seatdip checks your routes a few times a day.</li>
         <li>You only get an email for a real sale: at least 30% under the usual price.</li>
         <li>Your link is your login, so keep this email. You can also sign in with a code any time.</li></ul>`),
    text: `Welcome, ${name}.\n\nConfirm your email and turn on your alerts:\n${link}\n\nSeatdip is already watching ${routes} routes from ${origin}. You only get an email for a real sale. Your link is your login, so keep this email.`,
  };
}
