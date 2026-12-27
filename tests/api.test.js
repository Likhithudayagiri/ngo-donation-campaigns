const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_for_phase1';
process.env.JWT_EXPIRES_IN = '1h';
process.env.SQLITE_DB_PATH = path.resolve(process.cwd(), 'data', 'test_phase1.db');
process.env.LOG_DIR = path.resolve(process.cwd(), 'logs');
process.env.RECEIPTS_DIR = path.resolve(process.cwd(), 'storage', 'test_receipts');
process.env.EXPORTS_DIR = path.resolve(process.cwd(), 'storage', 'test_exports');

const env = require('../src/config/env');
const { initDatabase, closeDatabase } = require('../src/config/db');
const app = require('../src/app');

let server;
let baseUrl;

let adminToken;
let coordinatorToken;
let otherCoordinatorToken;
let donorToken;
let otherDonorToken;

let verifiedNgoId;
let unverifiedNgoId;
let campaignId;
let donationId;
let receiptId;
let updateId;

async function request(endpoint, { method = 'GET', token, body, rawBody } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined || rawBody !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  if (res.status === 204) {
    return { status: 204, data: null, headers: res.headers };
  }
  if (contentType.includes('application/json')) {
    return { status: res.status, data: await res.json(), headers: res.headers };
  }
  return { status: res.status, data: await res.text(), headers: res.headers };
}

test.before(async () => {
  await fs.rm(env.sqliteDbPath, { force: true });
  await fs.rm(env.receiptsDir, { recursive: true, force: true });
  await fs.rm(env.exportsDir, { recursive: true, force: true });
  await initDatabase(env.sqliteDbPath);

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  closeDatabase();
  await fs.rm(env.sqliteDbPath, { force: true });
  await fs.rm(env.receiptsDir, { recursive: true, force: true });
  await fs.rm(env.exportsDir, { recursive: true, force: true });
});

test('Health check and malformed JSON handling', async () => {
  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.success, true);

  const badJson = await request('/auth/login', {
    method: 'POST',
    rawBody: '{ "email": "bad" ',
  });
  assert.equal(badJson.status, 400);
  assert.equal(badJson.data.success, false);
});

test('Auth: register, validation, duplicate 409, login, expired/invalid JWT 401', async () => {
  const badReg = await request('/auth/register', {
    method: 'POST',
    body: { name: 'A', email: 'not-email', password: '123', role: 'hacker' },
  });
  assert.equal(badReg.status, 400);
  assert.equal(badReg.data.success, false);

  const users = [
    { name: 'Admin User', email: 'admin@test.org', password: 'Password@123', role: 'admin' },
    { name: 'Coord One', email: 'coord1@test.org', password: 'Password@123', role: 'ngo_coordinator' },
    { name: 'Coord Two', email: 'coord2@test.org', password: 'Password@123', role: 'ngo_coordinator' },
    { name: 'Donor One', email: 'donor1@test.org', password: 'Password@123', role: 'donor' },
    { name: 'Donor Two', email: 'donor2@test.org', password: 'Password@123', role: 'donor' },
  ];

  for (const u of users) {
    const res = await request('/auth/register', { method: 'POST', body: u });
    assert.equal(res.status, 201);
    assert.equal(res.data.success, true);
    assert.equal(res.data.data.user.password_hash, undefined);
  }

  const dup = await request('/auth/register', { method: 'POST', body: users[0] });
  assert.equal(dup.status, 409);

  const badLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: 'admin@test.org', password: 'WrongPassword' },
  });
  assert.equal(badLogin.status, 401);

  adminToken = (
    await request('/auth/login', {
      method: 'POST',
      body: { email: 'admin@test.org', password: 'Password@123' },
    })
  ).data.data.token;
  coordinatorToken = (
    await request('/auth/login', {
      method: 'POST',
      body: { email: 'coord1@test.org', password: 'Password@123' },
    })
  ).data.data.token;
  otherCoordinatorToken = (
    await request('/auth/login', {
      method: 'POST',
      body: { email: 'coord2@test.org', password: 'Password@123' },
    })
  ).data.data.token;
  donorToken = (
    await request('/auth/login', {
      method: 'POST',
      body: { email: 'donor1@test.org', password: 'Password@123' },
    })
  ).data.data.token;
  otherDonorToken = (
    await request('/auth/login', {
      method: 'POST',
      body: { email: 'donor2@test.org', password: 'Password@123' },
    })
  ).data.data.token;

  const noToken = await request('/auth/me');
  assert.equal(noToken.status, 401);

  const expiredToken = jwt.sign({ id: 1, role: 'admin', email: 'admin@test.org' }, env.jwtSecret, {
    expiresIn: '-10s',
  });
  const expiredRes = await request('/auth/me', { token: expiredToken });
  assert.equal(expiredRes.status, 401);

  const meRes = await request('/auth/me', { token: adminToken });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.data.data.user.role, 'admin');
});

test('NGOs: CRUD, RBAC, duplicate reg 409, and admin verification workflow', async () => {
  const donorCreate = await request('/ngos', {
    method: 'POST',
    token: donorToken,
    body: {
      name: 'Blocked NGO',
      registrationNumber: 'REG-999',
      email: 'x@ngo.org',
      city: 'Delhi',
      description: 'Should fail for donor role',
    },
  });
  assert.equal(donorCreate.status, 403);

  const createVerified = await request('/ngos', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      name: 'Seva Water Trust',
      registrationNumber: 'REG-HYD-01',
      email: 'contact@sevawater.org',
      city: 'Hyderabad',
      description: 'Providing clean water and sanitation.',
    },
  });
  assert.equal(createVerified.status, 201);
  assert.equal(createVerified.data.data.is_verified, 0);
  verifiedNgoId = createVerified.data.data.id;

  const dupReg = await request('/ngos', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      name: 'Duplicate Trust',
      registrationNumber: 'REG-HYD-01',
      email: 'dup@ngo.org',
      city: 'Hyderabad',
      description: 'Duplicate registration test.',
    },
  });
  assert.equal(dupReg.status, 409);

  const createUnverified = await request('/ngos', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      name: 'Unverified Relief',
      registrationNumber: 'REG-HYD-02',
      email: 'relief@ngo.org',
      city: 'Pune',
      description: 'Pending verification NGO.',
    },
  });
  assert.equal(createUnverified.status, 201);
  unverifiedNgoId = createUnverified.data.data.id;

  const coordVerifyAttempt = await request(`/ngos/${verifiedNgoId}/verify`, {
    method: 'PATCH',
    token: coordinatorToken,
    body: { verificationStatus: 'verified' },
  });
  assert.equal(coordVerifyAttempt.status, 403);

  const adminVerify = await request(`/ngos/${verifiedNgoId}/verify`, {
    method: 'PATCH',
    token: adminToken,
    body: { verificationStatus: 'verified' },
  });
  assert.equal(adminVerify.status, 200);
  assert.equal(adminVerify.data.data.is_verified, 1);

  const otherCoordEdit = await request(`/ngos/${verifiedNgoId}`, {
    method: 'PUT',
    token: otherCoordinatorToken,
    body: { city: 'Mumbai' },
  });
  assert.equal(otherCoordEdit.status, 403);

  const coordEdit = await request(`/ngos/${verifiedNgoId}`, {
    method: 'PUT',
    token: coordinatorToken,
    body: { city: 'Hyderabad' },
  });
  assert.equal(coordEdit.status, 200);

  const listNgos = await request('/ngos', { token: donorToken });
  assert.equal(listNgos.status, 200);
  assert.ok(listNgos.data.data.length >= 2);
});

test('Campaigns: unverified NGO blocked (403), CRUD, and JOIN endpoint', async () => {
  const unverifiedCampaign = await request('/campaigns', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      ngoId: unverifiedNgoId,
      title: 'Should Not Go Live',
      description: 'Unverified NGO campaign attempt.',
      cause: 'Health',
      city: 'Pune',
      targetAmount: 10000,
      startDate: '2026-12-01',
      endDate: '2027-02-01',
    },
  });
  assert.equal(unverifiedCampaign.status, 403);

  const createCamp = await request('/campaigns', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      ngoId: verifiedNgoId,
      title: 'Clean Water Drive 2027',
      description: 'Building rainwater harvesting pits in 15 villages.',
      cause: 'Clean Water',
      city: 'Hyderabad',
      targetAmount: 50000,
      startDate: '2026-12-01',
      endDate: '2027-05-01',
    },
  });
  assert.equal(createCamp.status, 201);
  campaignId = createCamp.data.data.id;

  const badId = await request('/campaigns/abc', { token: donorToken });
  assert.equal(badId.status, 400);

  const missing = await request('/campaigns/99999', { token: donorToken });
  assert.equal(missing.status, 404);

  const details = await request(`/campaigns/${campaignId}/details`, { token: donorToken });
  assert.equal(details.status, 200);
  assert.equal(details.data.data.ngo_name, 'Seva Water Trust');
});

test('Donations, Receipts (fs/promises), Campaign Updates, JOINs, and CSV Streams', async () => {
  const coordDonateAttempt = await request('/donations', {
    method: 'POST',
    token: coordinatorToken,
    body: { campaignId, amount: 1000 },
  });
  assert.equal(coordDonateAttempt.status, 403);

  const donateRes = await request('/donations', {
    method: 'POST',
    token: donorToken,
    body: {
      campaignId,
      amount: 2500,
      paymentMethod: 'upi',
      message: 'Keep up the good work',
    },
  });
  assert.equal(donateRes.status, 201);
  donationId = donateRes.data.data.donation.id;
  receiptId = donateRes.data.data.receipt.id;

  const receiptFileOnDisk = donateRes.data.data.receipt.file_path;
  const diskContent = await fs.readFile(receiptFileOnDisk, 'utf8');
  assert.match(diskContent, /NGO DONATION OFFICIAL RECEIPT/);
  assert.match(diskContent, /2500\.00/);

  const campAfter = await request(`/campaigns/${campaignId}`, { token: donorToken });
  assert.equal(campAfter.data.data.raised_amount, 2500);

  const campDonationsJoin = await request(`/donations/campaign/${campaignId}`, {
    token: coordinatorToken,
  });
  assert.equal(campDonationsJoin.status, 200);
  assert.equal(campDonationsJoin.data.data.length, 1);
  assert.equal(campDonationsJoin.data.data[0].donor_name, 'Donor One');

  const dupReceipt = await request('/receipts', {
    method: 'POST',
    token: donorToken,
    body: { donationId },
  });
  assert.equal(dupReceipt.status, 409);

  const otherDonorReceipt = await request(`/receipts/${receiptId}/file`, {
    token: otherDonorToken,
  });
  assert.equal(otherDonorReceipt.status, 403);

  const receiptFileApi = await request(`/receipts/${receiptId}/file`, {
    token: donorToken,
  });
  assert.equal(receiptFileApi.status, 200);
  assert.match(receiptFileApi.data.data.content, /Clean Water Drive 2027/);

  const updateRes = await request('/campaign-updates', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      campaignId,
      title: 'Site Survey Done',
      content: 'Completed hydrogeological survey at 5 village sites.',
      milestonePercent: 20,
    },
  });
  assert.equal(updateRes.status, 201);
  updateId = updateRes.data.data.id;

  const updatesJoin = await request(`/campaign-updates/campaign/${campaignId}`, {
    token: donorToken,
  });
  assert.equal(updatesJoin.status, 200);
  assert.equal(updatesJoin.data.data.length, 1);

  const csvExport = await request(`/campaigns/${campaignId}/donations/export`, {
    token: coordinatorToken,
  });
  assert.equal(csvExport.status, 200);
  assert.match(csvExport.data, /d\*\*\*1@test\.org/);
  assert.doesNotMatch(csvExport.data, /donor1@test\.org/);

  const csvFileMask = await request(`/campaigns/${campaignId}/donations/mask-csv`, {
    method: 'POST',
    token: coordinatorToken,
    body: { inputFile: 'sample_donations.csv' },
  });
  assert.equal(csvFileMask.status, 200);
  assert.equal(csvFileMask.data.data.totalRows, 10);
  assert.equal(csvFileMask.data.data.validRows, 6);
  assert.equal(csvFileMask.data.data.badRowsCount, 4);

  const maskedOutContent = await fs.readFile(path.resolve(process.cwd(), csvFileMask.data.data.outputFile), 'utf8');
  assert.match(maskedOutContent, /a\*\*\*a@example\.com/);
  assert.doesNotMatch(maskedOutContent, /aarav\.sharma@example\.com/);

  const missingCsv = await request(`/campaigns/${campaignId}/donations/mask-csv`, {
    method: 'POST',
    token: coordinatorToken,
    body: { inputFile: 'does_not_exist.csv' },
  });
  assert.equal(missingCsv.status, 404);

  const editCamp = await request(`/campaigns/${campaignId}`, {
    method: 'PUT',
    token: coordinatorToken,
    body: { city: 'Secunderabad' },
  });
  assert.equal(editCamp.status, 200);

  const statusCamp = await request(`/campaigns/${campaignId}/status`, {
    method: 'PATCH',
    token: coordinatorToken,
    body: { status: 'active' },
  });
  assert.equal(statusCamp.status, 200);

  const editDonation = await request(`/donations/${donationId}`, {
    method: 'PUT',
    token: donorToken,
    body: { message: 'Updated donation message' },
  });
  assert.equal(editDonation.status, 200);

  const editUpdate = await request(`/campaign-updates/${updateId}`, {
    method: 'PUT',
    token: coordinatorToken,
    body: { milestonePercent: 30 },
  });
  assert.equal(editUpdate.status, 200);

  const editReceipt = await request(`/receipts/${receiptId}`, {
    method: 'PUT',
    token: coordinatorToken,
    body: { notes: 'Verified and thanked by NGO' },
  });
  assert.equal(editReceipt.status, 200);
});

test('Deletes (204) and error log file written', async () => {
  const delUpdate = await request(`/campaign-updates/${updateId}`, {
    method: 'DELETE',
    token: coordinatorToken,
  });
  assert.equal(delUpdate.status, 204);

  const delReceipt = await request(`/receipts/${receiptId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delReceipt.status, 204);

  const delDonation = await request(`/donations/${donationId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delDonation.status, 204);

  const delCamp = await request(`/campaigns/${campaignId}`, {
    method: 'DELETE',
    token: coordinatorToken,
  });
  assert.equal(delCamp.status, 204);

  const delNgo = await request(`/ngos/${unverifiedNgoId}`, {
    method: 'DELETE',
    token: adminToken,
  });
  assert.equal(delNgo.status, 204);

  const errorLog = await fs.readFile(path.join(env.logDir, 'error.log'), 'utf8');
  assert.match(errorLog, /status=404/);
});
