/**
 * MAZON & CO — Ontvanger voor offerte-aanvragen van de website
 * Slaat foto's/video's op in Google Drive en stuurt u een e-mail in Gmail.
 *
 * 1. Ga naar https://script.google.com  →  "Nieuw project"
 * 2. Plak deze hele code, vervang het e-mailadres hieronder en klik op Opslaan.
 * 3. Implementeren → Nieuwe implementatie → Type: Web-app
 *      Uitvoeren als: Ik      Toegang: Iedereen
 * 4. Geef toestemming (Drive, Gmail en Agenda) en kopieer de Web-app-URL (eindigt op /exec).
 * 5. Plak die URL in CONFIG.endpoint in index.html, schilder-amsterdam.html en schilder-rotterdam.html.
 */
const TO = 'thsadministracion@gmail.com';        // ← hier komen alle aanvragen binnen
const ROOT = 'Mazon & Co – Offerte-aanvragen';     // map in uw Google Drive
const MAX_ATTACH = 18 * 1024 * 1024;               // foto's tot ± 18 MB als bijlage, de rest als link
const ADD_TO_CALENDAR = true;                      // afspraakverzoeken als "te bevestigen" in uw Google Agenda zetten

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.website) return out_({ ok: true });                       // spam-val
    if (!/^[a-z0-9]{8,32}$/.test(d.sid || '')) return out_({ ok: false, error: 'sid' });
    const root = folder_(ROOT);

    if (d.action === 'upload') {
      const inbox = sub_(root, '_binnenkomend');
      const blob = Utilities.newBlob(Utilities.base64Decode(d.data), d.type || 'application/octet-stream', d.sid + '__' + clean_(d.name || 'bestand'));
      const file = inbox.createFile(blob);
      return out_({ ok: true, id: file.getId() });
    }

    if (d.action === 'submit') {
      const L = d.lead || {};
      const name = clean_(L.name).slice(0, 60) || 'Onbekend';
      const stamp = Utilities.formatDate(new Date(), 'Europe/Amsterdam', 'yyyy-MM-dd HH.mm');
      const files = [], atts = []; let attSize = 0; let folder = null;
      (d.files || []).slice(0, 40).forEach(id => {
        try {
          const f = DriveApp.getFileById(id);
          if (f.getName().indexOf(d.sid + '__') !== 0) return;
          if (!folder) folder = root.createFolder(`${stamp} — ${name} — ${clean_(L.zip || L.page || '')}`);
          f.moveTo(folder); f.setName(f.getName().split('__').slice(1).join('__'));
          files.push({ name: f.getName(), url: f.getUrl(), type: f.getMimeType(), size: f.getSize() });
          if (f.getMimeType().indexOf('image/') === 0 && attSize + f.getSize() < MAX_ATTACH) { atts.push(f.getBlob()); attSize += f.getSize(); }
        } catch (err) { }
      });

      const V = L.visit || null;
      let calLink = '';
      if (V && V.date && ADD_TO_CALENDAR) {
        try {
          const [y, m, dd] = V.date.split('-').map(Number);
          const t = String(V.slot || '').match(/(\d{1,2}):(\d{2}).*?(\d{1,2}):(\d{2})/);
          const start = new Date(y, m - 1, dd, t ? +t[1] : 9, t ? +t[2] : 0), end = new Date(y, m - 1, dd, t ? +t[3] : 10, t ? +t[4] : 0);
          const ev = CalendarApp.getDefaultCalendar().createEvent(`(Te bevestigen) Opname ${name}`, start, end, {
            location: V.address || '', description: `Tijdvak: ${V.slot}\nTel: ${L.phone || ''}\nE-mail: ${L.email || ''}\nWerk: ${(L.jobs || []).join(', ')}\n${L.notes || ''}` });
          ev.setColor(CalendarApp.EventColor.YELLOW);
          calLink = 'In uw Google Agenda gezet als "te bevestigen".';
        } catch (err) { calLink = 'Agenda-item kon niet worden gemaakt: ' + err; }
      }
      const row = (k, v) => v ? `<tr><td style="padding:6px 14px 6px 0;color:#666;vertical-align:top">${k}</td><td style="padding:6px 0">${esc_(v)}</td></tr>` : '';
      const rooms = (L.rooms || []).map(r => `<li>${esc_(r.name || 'Ruimte')}: ${esc_(r.l)} × ${esc_(r.b)} m, hoogte ${esc_(r.h)} m → ± ${r.wall} m² muur, ${r.ceil} m² plafond</li>`).join('');
      const list = files.map(f => `<li><a href="${f.url}">${esc_(f.name)}</a> <span style="color:#888">(${(f.size / 1048576).toFixed(1)} MB)</span></li>`).join('');
      const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">
        <h2 style="margin:0 0 12px">${esc_(L.type || 'Aanvraag')} — ${esc_(name)}</h2>
        <table style="border-collapse:collapse">
          ${V ? row('Afspraak', `${V.dateLabel || V.date}, ${V.slot}`) + row('Adres', V.address) : ''}
          ${row('Telefoon', L.phone)}${row('E-mail', L.email)}${row('Postcode', L.zip)}${row('Offerte via', L.pref)}
          ${row('Pagina', L.page)}${row('Taal', L.lang)}${row('Werk', (L.jobs || []).join(', '))}${row('Toelichting', L.notes)}
        </table>
        ${rooms ? `<h3 style="margin:18px 0 6px">Ruimtes & maten</h3><ul>${rooms}</ul>` : ''}
        ${files.length ? `<h3 style="margin:18px 0 6px">Bestanden (${files.length})</h3><ul>${list}</ul><p><a href="${folder.getUrl()}">Open de map in Google Drive</a></p>` : ''}
        ${calLink ? `<p style="color:#555">${esc_(calLink)}</p>` : ''}
        <p style="color:#888;font-size:12px">${V ? 'Beloofd aan de klant: bevestiging van de afspraak binnen de afgesproken tijd.' : 'Beloofd aan de klant: offerte binnen de afgesproken tijd.'}</p></div>`;

      const opts = { to: TO, subject: `${L.type === 'Terugbelverzoek' ? 'Bel terug' : V ? 'Afspraak aangevraagd ' + (V.dateLabel || V.date) + ' ' + V.slot : 'Nieuwe offerte-aanvraag'}: ${name}${L.zip ? ' (' + L.zip + ')' : ''}`, htmlBody: html, name: 'Mazon & Co website' };
      if (atts.length) opts.attachments = atts;
      if (/^\S+@\S+\.\S+$/.test(L.email || '')) opts.replyTo = L.email;
      MailApp.sendEmail(opts);
      return out_({ ok: true });
    }
    return out_({ ok: false, error: 'action' });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}
function doGet() { return out_({ ok: true, service: 'mazon-offerte' }); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function folder_(n) { const it = DriveApp.getFoldersByName(n); return it.hasNext() ? it.next() : DriveApp.createFolder(n); }
function sub_(p, n) { const it = p.getFoldersByName(n); return it.hasNext() ? it.next() : p.createFolder(n); }
function clean_(s) { return String(s || '').replace(/[\\/:*?"<>|]/g, '').trim(); }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/** Ejecuta esta función una vez desde el editor: pide los permisos y te manda un email de prueba. */
function probar() {
  folder_(ROOT);
  if (ADD_TO_CALENDAR) CalendarApp.getDefaultCalendar();
  MailApp.sendEmail(TO, 'Prueba Mazon & Co: el script funciona ✅', 'Si lees esto, el formulario de la web podrá enviarte los pedidos a este correo.');
}
