import QRCode from 'qrcode';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';

// Only public registry identifiers enter the link. No access to browser credentials.
export async function setupLinks(publishers, directory) {
  const links = [];
  for (const publisher of publishers) {
    const repo = publisher.sourceRepo;
    if (publisher.test || typeof repo !== 'string' || !/^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(repo)
        || /^\.{1,2}$/.test(repo.split('/')[1])) continue;
    const id = repo.toLowerCase();
    if (publishers.filter(p => !p.test && p.sourceRepo?.toLowerCase() === id).length !== 1) continue;
    const url = 'https://hydrantenjaeger.de/#setup=' + id;
    const file = 'setup-' + id.replace('/', '~') + '.png';
    await writeFile(path.join(directory, file), await QRCode.toBuffer(url, { scale: 12, errorCorrectionLevel: 'Q' }));
    links.push(`<details><summary>${id}</summary>
      <p><a href="${url}">Hydranten Jäger einrichten</a></p>
      <img class="setup-code" src="${file}" alt="Einrichtungscode für ${id}" loading="lazy">
      <p><a download href="${file}">QR-Code herunterladen</a></p></details>`);
  }
  return links.join('\n');
}
