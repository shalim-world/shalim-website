const EMAIL_ENDPOINT = "https://api.resend.com/emails";
const FROM = "SHALIM <hello@shalim.world>";
const OWNER = "hello@shalim.world";

// ---------------------------------------------------------------------------
// HubSpot (added 14 Dec 2026). Sends each valid signup to the HubSpot form
// "SHALIM Priority Access / Signup" through the Forms API v3. It never makes
// the signup fail: errors and timeouts are logged and ignored.
// ---------------------------------------------------------------------------
const HUBSPOT_PORTAL_ID = "247541836";
const HUBSPOT_FORM_GUID = "47d0bce7-bc92-4487-aeb5-377cff2f427a";
const HUBSPOT_TIMEOUT_MS = 5000;

const HUBSPOT_COLLECTION = {
  dubai: { location: "Dubai", target: "The Dubai Collection (later in 2027, dates to be announced)", edition: "" },
  madrid: { location: "Madrid", target: "The Madrid Collection (May 2027)", edition: "Madrid" },
  both: { location: "Both/Other", target: "The Dubai Collection (later in 2027, dates to be announced); The Madrid Collection (May 2027)", edition: "Madrid" },
};

function brisbaneDate() {
  // YYYY-MM-DD in Australia/Brisbane (the portal's intended time zone).
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

// The HubSpot form "SHALIM Priority Access / Signup" has these fields:
// firstname, lastname, email, and (since the republish on 14 Dec 2026) the
// optional country, target_collection, hs_language and marketing_consent.
// Only these are sent. edition_interest exists as a property but is not on the form.
const HUBSPOT_TARGET_COLLECTION = {
  dubai: "The Dubai Collection · Later in 2027 · Dates to be announced",
  madrid: "The Madrid Collection · 17–23 May 2027",
  both: "The Dubai Collection · Later in 2027 · Dates to be announced; The Madrid Collection · 17–23 May 2027",
};

// Site language choice -> HubSpot hs_language code. Unknown choices are omitted.
function hubspotLanguage(preferredLanguage) {
  const lang = String(preferredLanguage || "").trim().toLowerCase();
  if (lang === "english") return "en";
  if (lang === "spanish" || lang === "español" || lang === "espanol") return "es";
  return "";
}

function hubspotFields({ name, email, country, preferredLanguage, collectionInterest, consent }) {
  const [firstname, ...rest] = name.split(/\s+/);
  const lastname = rest.join(" ");
  const values = {
    email,
    firstname,
    lastname,
    country,
    target_collection: HUBSPOT_TARGET_COLLECTION[collectionInterest] || "",
    hs_language: hubspotLanguage(preferredLanguage),
    // marketing_consent is a dropdown with internal values "Yes" and "No".
    marketing_consent: consent ? "Yes" : "No",
  };
  return Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== null && String(value) !== "")
    .map(([fieldName, value]) => ({ objectTypeId: "0-1", name: fieldName, value: String(value) }));
}

// pageUri must be on a domain HubSpot knows (shalim.world). If the Referer is
// another host, e.g. the shalim-preview.netlify.app preview site, HubSpot files
// the submission as spam ("Unregistered Site Domain") and creates no contact.
// (Changed 14 Dec 2026.)
const HUBSPOT_PAGE_URI = "https://shalim.world/#priority-access";
const HUBSPOT_KNOWN_HOSTS = new Set(["shalim.world", "www.shalim.world"]);

function hubspotContext(req) {
  const referer = req.headers.get("referer") || "";
  let pageUri = HUBSPOT_PAGE_URI;
  try {
    const u = new URL(referer);
    if (u.protocol === "https:" && HUBSPOT_KNOWN_HOSTS.has(u.hostname)) pageUri = referer;
  } catch {}
  const context = { pageUri, pageName: "SHALIM – Priority Access" };
  const cookie = req.headers.get("cookie") || "";
  const hutk = (cookie.match(/(?:^|;\s*)hubspotutk=([^;]+)/) || [])[1];
  if (hutk) context.hutk = hutk;
  const ip = req.headers.get("x-nf-client-connection-ip");
  if (ip) context.ipAddress = ip;
  return context;
}

async function submitToHubSpot(req, data) {
  const url = "https://api.hsforms.com/submissions/v3/integration/submit/" + HUBSPOT_PORTAL_ID + "/" + HUBSPOT_FORM_GUID;
  const signal = AbortSignal.timeout(HUBSPOT_TIMEOUT_MS);
  let fields = hubspotFields(data);
  const context = hubspotContext(req);
  try {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ submittedAt: String(Date.now()), fields, context }),
        signal,
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok) {
        console.log("HubSpot response", response.status, JSON.stringify(result).slice(0, 300), "pageUri:", context.pageUri, "fields:", fields.map((f) => f.name).join(","));
        return { ok: true, attempt };
      }
      // If HubSpot rejects only fields that aren't on the form, retry once without them.
      const errors = Array.isArray(result.errors) ? result.errors : [];
      const notOnForm = errors
        .filter((e) => e && e.errorType === "FIELD_NOT_IN_FORM_DEFINITION")
        .map((e) => (String(e.message || "").match(/fields\.([A-Za-z0-9_]+)/) || [])[1])
        .filter(Boolean);
      if (attempt === 1 && notOnForm.length && notOnForm.length === errors.length) {
        console.warn("HubSpot: fields not on form, retrying without them:", notOnForm.join(", "));
        fields = fields.filter((f) => !notOnForm.includes(f.name));
        continue;
      }
      console.error("HubSpot submission rejected:", response.status, JSON.stringify(result).slice(0, 1000));
      return { ok: false, status: response.status };
    }
  } catch (error) {
    console.error("HubSpot submission error:", error && error.name, error && error.message);
    return { ok: false, error: String(error && error.message) };
  }
  return { ok: false };
}

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function isEmail(value = "") {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim());
}

async function sendEmail(apiKey, message) {
  const response = await fetch(EMAIL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(message),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || `Resend returned ${response.status}`);
  }
  return data;
}

function collectionDetails(value = "") {
  const key = String(value).trim().toLowerCase();
  if (key === "dubai") return {
    key: "dubai",
    ownerLabel: "The Dubai Collection — Later in 2027, dates to be announced",
    enTitle: "The Dubai Collection", esTitle: "The Dubai Collection",
    enDates: "Later in 2027 · Dates to be announced", esDates: "Más adelante en 2027 · Fechas por anunciar",
    enPlace: "Dubai", esPlace: "Dubái",
  };
  if (key === "both") return {
    key: "both",
    ownerLabel: "Both Collections — Dubai + Madrid",
    enTitle: "The Dubai Collection and The Madrid Collection",
    esTitle: "The Dubai Collection y The Madrid Collection",
    enDates: "Dubai · Later in 2027 · Dates to be announced  |  Madrid · 17–23 May 2027",
    esDates: "Dubái · Más adelante en 2027 · Fechas por anunciar  |  Madrid · 17–23 mayo 2027",
    enPlace: "Dubai and Madrid", esPlace: "Dubái y Madrid",
  };
  return {
    key: "madrid",
    ownerLabel: "The Madrid Collection — 17–23 May 2027",
    enTitle: "The Madrid Collection", esTitle: "The Madrid Collection",
    enDates: "17–23 May 2027", esDates: "17–23 mayo 2027",
    enPlace: "Madrid", esPlace: "Madrid",
  };
}

function confirmationCopy(name, language, collectionValue) {
  const safeName = escapeHtml(name);
  const textName = String(name).trim();
  const c = collectionDetails(collectionValue);
  const logoUrl = "https://shalim.world/assets/shalim-logo-email.png";

  const shell = (content, tagline, footerNote) => `
    <div style="margin:0;padding:28px 14px;background:#f3f0ea;font-family:Arial,Helvetica,sans-serif;color:#1c1b19;">
      <div style="max-width:680px;margin:0 auto;background:#fffdf9;border:1px solid #e8e2d8;border-radius:16px;padding:44px 42px 30px;line-height:1.72;font-size:16px;box-sizing:border-box;">
        ${content}
        <div style="margin-top:30px;line-height:1.65;">
          <strong>Verónica Ballesta &amp; Christian Young</strong><br>SHALIM<br>
          <a href="mailto:hello@shalim.world" style="color:#1c1b19;text-decoration:none;">hello@shalim.world</a><br>
          <a href="https://shalim.world" style="color:#1c1b19;text-decoration:none;">shalim.world</a>
        </div>
        <div style="margin-top:38px;padding-top:30px;border-top:1px solid #eee7dc;text-align:center;">
          <img src="${logoUrl}" alt="SHALIM" width="240" style="display:block;width:240px;max-width:62%;height:auto;margin:0 auto 12px;border:0;outline:none;text-decoration:none;">
          <div style="font-family:Georgia,'Times New Roman',serif;font-style:italic;font-size:15px;color:#6d6253;">${tagline}</div>
        </div>
        <div style="margin-top:24px;font-size:11px;color:#9a9288;text-align:center;">${footerNote}</div>
      </div>
    </div>`;

  if (language === "es") {
    const subject = c.key === "dubai" ? "Ya estás dentro — The Dubai Collection | SHALIM" : c.key === "both" ? "Ya estás dentro — Dubai + Madrid | SHALIM" : "Ya estás dentro — The Madrid Collection | SHALIM";
    const intro = c.key === "both" ? `Ahora formas parte del Acceso Prioritario de <strong>The Dubai Collection</strong> y <strong>The Madrid Collection</strong>.` : `Ahora formas parte del Acceso Prioritario de <strong>${c.esTitle}</strong>.`;
    const shaping = c.key === "both" ? "Estamos dando forma a ambas Collections junto a artistas, creativos, voces culturales, espacios y colaboradores en Dubái y Madrid." : `Estamos dando forma a la Collection junto a artistas, creativos y colaboradores en ${c.esPlace}.`;
    const textIntro = c.key === "both" ? "Ahora formas parte del Acceso Prioritario de The Dubai Collection y The Madrid Collection." : `Ahora formas parte del Acceso Prioritario de ${c.esTitle}.`;
    const textShaping = c.key === "both" ? "Estamos dando forma a ambas Collections junto a artistas, creativos, voces culturales, espacios y colaboradores en Dubái y Madrid." : `Estamos dando forma a la Collection junto a artistas, creativos y colaboradores en ${c.esPlace}.`;
    const content = `<p style="margin:0 0 18px;">Hola <strong>${safeName}</strong>,</p><p style="margin:0 0 18px;">Gracias por unirte al <strong>Acceso Prioritario de SHALIM</strong>.</p><p style="margin:0 0 10px;">${intro}</p><p style="margin:0 0 18px;color:#8a6b32;"><strong>${escapeHtml(c.esDates)}</strong></p><p style="margin:0 0 18px;">${shaping} Como parte del Acceso Prioritario, serás de los primeros en recibir:</p><ul style="margin:0 0 22px 20px;padding:0;"><li style="margin:6px 0;">novedades sobre el programa</li><li style="margin:6px 0;">presentación de artistas y colaboradores</li><li style="margin:6px 0;">detalles prácticos y de alojamiento</li><li style="margin:6px 0;">el precio final</li><li style="margin:6px 0;">acceso anticipado cuando se abran las reservas</li></ul><p style="margin:0 0 18px;">Por ahora no tienes que hacer nada más.</p><p style="margin:0 0 18px;">Nos hace mucha ilusión que formes parte de SHALIM.</p>`;
    const text = `Hola ${textName},\n\nGracias por unirte al Acceso Prioritario de SHALIM.\n\n${textIntro}\n${c.esDates}\n\n${textShaping}\n\nComo parte del Acceso Prioritario, serás de los primeros en recibir:\n\n• novedades sobre el programa\n• presentación de artistas y colaboradores\n• detalles prácticos y de alojamiento\n• el precio final\n• acceso anticipado cuando se abran las reservas\n\nPor ahora no tienes que hacer nada más.\n\nNos hace mucha ilusión que formes parte de SHALIM.\n\nVerónica Ballesta & Christian Young\nSHALIM\nhello@shalim.world\nshalim.world\n\nFormada por artistas. Vivida desde dentro.\n\nRecibes este email porque te has registrado en el Acceso Prioritario de SHALIM.`;
    return {subject,text,html:shell(content,"Formada por artistas. Vivida desde dentro.","Recibes este email porque te has registrado en el Acceso Prioritario de SHALIM.")};
  }

  const subject = c.key === "dubai" ? "You’re in — The Dubai Collection | SHALIM" : c.key === "both" ? "You’re in — Dubai + Madrid | SHALIM" : "You’re in — The Madrid Collection | SHALIM";
  const intro = c.key === "both" ? `You’re now on Priority Access for <strong>The Dubai Collection</strong> and <strong>The Madrid Collection</strong>.` : `You’re now on Priority Access for <strong>${c.enTitle}</strong>.`;
  const shaping = c.key === "both" ? "We’re shaping both Collections with artists, creatives, cultural voices, venues and partners in Dubai and Madrid." : `We’re shaping the Collection with artists, creatives and partners in ${c.enPlace}.`;
  const textIntro = c.key === "both" ? "You’re now on Priority Access for The Dubai Collection and The Madrid Collection." : `You’re now on Priority Access for ${c.enTitle}.`;
  const textShaping = c.key === "both" ? "We’re shaping both Collections with artists, creatives, cultural voices, venues and partners in Dubai and Madrid." : `We’re shaping the Collection with artists, creatives and partners in ${c.enPlace}.`;
  const content = `<p style="margin:0 0 18px;">Hi <strong>${safeName}</strong>,</p><p style="margin:0 0 18px;">Thank you for joining <strong>SHALIM Priority Access</strong>.</p><p style="margin:0 0 10px;">${intro}</p><p style="margin:0 0 18px;color:#8a6b32;"><strong>${escapeHtml(c.enDates)}</strong></p><p style="margin:0 0 18px;">${shaping} As part of Priority Access, you’ll be among the first to receive:</p><ul style="margin:0 0 22px 20px;padding:0;"><li style="margin:6px 0;">programme updates</li><li style="margin:6px 0;">artist and collaborator reveals</li><li style="margin:6px 0;">practical and accommodation details</li><li style="margin:6px 0;">final pricing</li><li style="margin:6px 0;">early access when reservations open</li></ul><p style="margin:0 0 18px;">There’s nothing else you need to do for now.</p><p style="margin:0 0 18px;">We’re excited to have you with SHALIM.</p>`;
  const text = `Hi ${textName},\n\nThank you for joining SHALIM Priority Access.\n\n${textIntro}\n${c.enDates}\n\n${textShaping}\n\nAs part of Priority Access, you’ll be among the first to receive:\n\n• programme updates\n• artist and collaborator reveals\n• practical and accommodation details\n• final pricing\n• early access when reservations open\n\nThere’s nothing else you need to do for now.\n\nWe’re excited to have you with SHALIM.\n\nVerónica Ballesta & Christian Young\nSHALIM\nhello@shalim.world\nshalim.world\n\nShaped with artists. Lived from within.\n\nYou’re receiving this email because you joined SHALIM Priority Access.`;
  return {subject,text,html:shell(content,"Shaped with artists. Lived from within.","You’re receiving this email because you joined SHALIM Priority Access.")};
}

export default async (req) => {
  if (req.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request" }, { status: 400 });
  }

  // Netlify honeypot field: silently accept bots without sending email.
  if (body["bot-field"]) {
    return Response.json({ ok: true });
  }

  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim();
  const country = String(body.country || "").trim();
  const preferredLanguage = String(body["preferred-language"] || "").trim();
  const profile = String(body.profile || "").trim();
  const collectionInterest = String(body["collection-interest"] || "madrid").trim().toLowerCase();
  const consent = body.consent;
  const siteLanguage = String(body.siteLanguage || "").toLowerCase();

  if (!name || !isEmail(email) || !consent || !["dubai", "madrid", "both"].includes(collectionInterest)) {
    return Response.json({ ok: false, error: "Required fields are missing" }, { status: 400 });
  }

  // HubSpot runs alongside the emails; its outcome never changes the response.
  const hubspot = submitToHubSpot(req, { name, email, country, preferredLanguage, profile, collectionInterest, consent: Boolean(consent) })
    .then((r) => r)
    .catch((error) => { console.error("HubSpot unexpected error:", error); return { ok: false }; });

  const apiKey = Netlify.env.get("RESEND_API_KEY");
  if (!apiKey) {
    console.error("RESEND_API_KEY is missing");
    await hubspot;
    return Response.json({ ok: false, error: "Email service is not configured" }, { status: 500 });
  }

  const preferred = preferredLanguage.toLowerCase();
  const language = preferred === "spanish" || preferred === "español" ||
    (preferred === "other" && siteLanguage === "es") ? "es" : "en";

  const collection = collectionDetails(collectionInterest);

  const safe = {
    name: escapeHtml(name),
    email: escapeHtml(email),
    country: escapeHtml(country || "—"),
    preferredLanguage: escapeHtml(preferredLanguage || "—"),
    profile: escapeHtml(profile || "—"),
    collection: escapeHtml(collection.ownerLabel),
  };

  // profile, UTM parameters and referrer are not fields on the HubSpot form
  // (checked 14 Dec 2026). They stay in the notification email and the browser only.
  const attributionKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"];
  const attribution = attributionKeys
    .map((key) => [key, String(body[key] || "").trim()])
    .filter(([, value]) => value);
  const referrer = String(body.referrer || "").trim();
  const attributionText = attribution.length || referrer
    ? `\n\nLanding attribution (not sent to HubSpot)\n${attribution.map(([key, value]) => `${key}: ${value}`).join("\n")}${referrer ? `\nreferrer: ${referrer}` : ""}`
    : "";
  const attributionHtml = attribution.length || referrer
    ? `<p><strong>Landing attribution (not sent to HubSpot)</strong><br>${attribution.map(([key, value]) => `<strong>${escapeHtml(key)}:</strong> ${escapeHtml(value)}`).join("<br>")}${referrer ? `<br><strong>referrer:</strong> ${escapeHtml(referrer)}` : ""}</p>`
    : "";

  const ownerText = `NEW SHALIM PRIORITY ACCESS REGISTRATION\n\nName: ${name}\nEmail: ${email}\nCollection: ${collection.ownerLabel}\nCountry: ${country || "—"}\nPreferred language: ${preferredLanguage || "—"}\nProfile: ${profile || "—"}${attributionText}`;
  const ownerHtml = `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#171717;max-width:640px;margin:auto"><h2 style="margin-bottom:20px">New SHALIM Priority Access registration</h2><p><strong>Name:</strong> ${safe.name}<br><strong>Email:</strong> ${safe.email}<br><strong>Collection:</strong> ${safe.collection}<br><strong>Country:</strong> ${safe.country}<br><strong>Preferred language:</strong> ${safe.preferredLanguage}<br><strong>Profile:</strong> ${safe.profile}</p>${attributionHtml}</div>`;
  const confirmation = confirmationCopy(name, language, collectionInterest);

  try {
    await sendEmail(apiKey, {
      from: FROM,
      to: [OWNER],
      reply_to: email,
      subject: `New Priority Access — ${collection.ownerLabel} — ${name}`,
      text: ownerText,
      html: ownerHtml,
    });

    await sendEmail(apiKey, {
      from: FROM,
      to: [email],
      reply_to: OWNER,
      subject: confirmation.subject,
      text: confirmation.text,
      html: confirmation.html,
    });

    await hubspot;
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Priority Access email error:", error);
    await hubspot;
    return Response.json({ ok: false, error: "Email delivery failed" }, { status: 502 });
  }
};
