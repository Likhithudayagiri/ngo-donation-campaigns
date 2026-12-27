const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable, Transform, Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const AppError = require('./AppError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function maskEmail(email) {
  if (typeof email !== 'string') return null;
  const trimmed = email.trim();
  if (!EMAIL_REGEX.test(trimmed)) return null;

  const atIndex = trimmed.indexOf('@');
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1);

  if (local.length <= 1) {
    return `***@${domain}`;
  }
  if (local.length === 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

function escapeCsvValue(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvLine(line) {
  const fields = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function createCampaignDonationReadable(fetchBatchFn, batchSize = 50) {
  let offset = 0;
  let buffer = [];
  let exhausted = false;

  return new Readable({
    objectMode: true,
    async read() {
      try {
        while (buffer.length === 0 && !exhausted) {
          const rows = await fetchBatchFn(batchSize, offset);
          if (!rows || rows.length === 0) {
            exhausted = true;
          } else {
            offset += rows.length;
            buffer = rows;
          }
        }

        if (buffer.length > 0) {
          this.push(buffer.shift());
        } else {
          this.push(null);
        }
      } catch (err) {
        this.destroy(err);
      }
    },
  });
}

function createDonationCsvTransform(badRows = []) {
  let headerWritten = false;
  let rowNumber = 0;

  return new Transform({
    writableObjectMode: true,
    readableObjectMode: false,
    transform(row, _encoding, callback) {
      try {
        if (!headerWritten) {
          this.push('donation_id,campaign_id,donor_name,donor_email_masked,amount,payment_method,status,donated_at\n');
          headerWritten = true;
        }

        rowNumber += 1;
        const masked = maskEmail(row.donor_email);
        const amount = Number(row.amount);

        if (!masked) {
          badRows.push({ rowNumber, reason: 'Invalid donor email', raw: row });
          return callback();
        }
        if (!Number.isFinite(amount) || amount <= 0) {
          badRows.push({ rowNumber, reason: 'Invalid donation amount', raw: row });
          return callback();
        }

        const line = [
          escapeCsvValue(row.id),
          escapeCsvValue(row.campaign_id),
          escapeCsvValue(row.donor_name || 'Donor'),
          escapeCsvValue(masked),
          escapeCsvValue(amount.toFixed(2)),
          escapeCsvValue(row.payment_method || 'upi'),
          escapeCsvValue(row.status || 'completed'),
          escapeCsvValue(row.donated_at || ''),
        ].join(',') + '\n';

        this.push(line);
        return callback();
      } catch (err) {
        return callback(err);
      }
    },
    flush(callback) {
      if (!headerWritten) {
        this.push('donation_id,campaign_id,donor_name,donor_email_masked,amount,payment_method,status,donated_at\n');
      }
      callback();
    },
  });
}

function createCsvFileMaskTransform(badRows = []) {
  let remainder = '';
  let lineNumber = 0;
  let headers = null;
  let emailIdx = -1;
  let amountIdx = -1;
  const stats = { totalRows: 0, validRows: 0 };

  const processLine = (rawLine, pushFn) => {
    const trimmed = rawLine.replace(/\r$/, '');
    if (trimmed === '') return;

    lineNumber += 1;
    const fields = parseCsvLine(trimmed);

    if (!headers) {
      headers = fields.map((h) => h.toLowerCase());
      emailIdx = headers.indexOf('donor_email');
      amountIdx = headers.indexOf('amount');
      if (emailIdx === -1) {
        throw new AppError(400, 'CSV header must include a donor_email column');
      }
      const outHeaders = fields.map((h, idx) => (idx === emailIdx ? 'donor_email_masked' : h));
      pushFn(outHeaders.map(escapeCsvValue).join(',') + '\n');
      return;
    }

    stats.totalRows += 1;

    if (fields.length !== headers.length) {
      badRows.push({ lineNumber, reason: `Expected ${headers.length} columns, got ${fields.length}`, rawLine: trimmed });
      return;
    }

    const masked = maskEmail(fields[emailIdx]);
    if (!masked) {
      badRows.push({ lineNumber, reason: 'Invalid or missing donor_email', rawLine: trimmed });
      return;
    }

    if (amountIdx !== -1) {
      const amount = Number(fields[amountIdx]);
      if (!Number.isFinite(amount) || amount <= 0) {
        badRows.push({ lineNumber, reason: 'Amount must be a positive number', rawLine: trimmed });
        return;
      }
    }

    const maskedFields = fields.map((val, idx) => (idx === emailIdx ? masked : val));
    stats.validRows += 1;
    pushFn(maskedFields.map(escapeCsvValue).join(',') + '\n');
  };

  const transform = new Transform({
    transform(chunk, _encoding, callback) {
      try {
        remainder += chunk.toString('utf8');
        const lines = remainder.split('\n');
        remainder = lines.pop() ?? '';

        for (const line of lines) {
          processLine(line, (out) => this.push(out));
        }
        callback();
      } catch (err) {
        callback(err);
      }
    },
    flush(callback) {
      try {
        if (remainder.trim() !== '') {
          processLine(remainder, (out) => this.push(out));
        }
        callback();
      } catch (err) {
        callback(err);
      }
    },
  });

  transform.stats = stats;
  return transform;
}

async function streamDonationsToWritable(fetchBatchFn, writableStream, badRowsReportPath = null) {
  const badRows = [];
  const readable = createCampaignDonationReadable(fetchBatchFn);
  const transform = createDonationCsvTransform(badRows);

  await pipeline(readable, transform, writableStream);

  if (badRowsReportPath && badRows.length > 0) {
    await fs.mkdir(path.dirname(badRowsReportPath), { recursive: true });
    await fs.writeFile(badRowsReportPath, JSON.stringify(badRows, null, 2), 'utf8');
  }

  return { badRows };
}

async function streamMaskCsvFile(inputPath, outputPath, badRowsPath) {
  try {
    await fs.access(inputPath);
  } catch {
    throw new AppError(404, `Input CSV file not found: ${inputPath}`);
  }

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.mkdir(path.dirname(badRowsPath), { recursive: true });

  const badRows = [];
  const readable = fsSync.createReadStream(inputPath, { encoding: 'utf8', highWaterMark: 16 * 1024 });
  const transform = createCsvFileMaskTransform(badRows);
  const writable = fsSync.createWriteStream(outputPath, { encoding: 'utf8' });

  await pipeline(readable, transform, writable);
  await fs.writeFile(badRowsPath, JSON.stringify(badRows, null, 2), 'utf8');

  return {
    totalRows: transform.stats.totalRows,
    validRows: transform.stats.validRows,
    badRowsCount: badRows.length,
    badRows,
  };
}

function createMemoryCollectWritable() {
  const chunks = [];
  const writable = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      callback();
    },
  });
  writable.getOutput = () => Buffer.concat(chunks).toString('utf8');
  return writable;
}

module.exports = {
  maskEmail,
  createCampaignDonationReadable,
  createDonationCsvTransform,
  createCsvFileMaskTransform,
  streamDonationsToWritable,
  streamMaskCsvFile,
  createMemoryCollectWritable,
};
