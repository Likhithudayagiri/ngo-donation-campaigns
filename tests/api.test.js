const test = require('node:test');
const mongoose = require('mongoose');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const jwt = require('jsonwebtoken');


process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_key_for_phase2';
process.env.JWT_EXPIRES_IN = '1h';

process.env.LOG_DIR = path.resolve(process.cwd(), 'logs');
process.env.RECEIPTS_DIR = path.resolve(process.cwd(), 'storage', 'test_receipts_mongo');
process.env.EXPORTS_DIR = path.resolve(process.cwd(), 'storage', 'test_exports_mongo');

const env = require('../src/config/env');
if (!env.mongodbUri.includes('ngo_campaign_test')) {
  throw new Error('Tests must use the ngo_campaign_test database');
}
const { connectDatabase, closeDatabase } = require('../src/config/db');
const Ngo = require('../src/models/ngo.model');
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
let campaign2Id;
let campaign3Id;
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
  await fs.rm(env.receiptsDir, { recursive: true, force: true });
  await fs.rm(env.exportsDir, { recursive: true, force: true });

  await connectDatabase(env.mongodbUri);
  await mongoose.connection.dropDatabase();

  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  if (server) {
  await new Promise((resolve) => server.close(resolve));
}
  await closeDatabase();
  await fs.rm(env.receiptsDir, { recursive: true, force: true });
  await fs.rm(env.exportsDir, { recursive: true, force: true });
});

test('Health check and malformed JSON handling (MongoDB Phase 2)', async () => {
  const health = await request('/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.success, true);
  assert.equal(health.data.data.database, 'mongodb');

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
    body: { name: 'A', email: 'not-email', password: '123', role: 'invalid_role' },
  });
  assert.equal(badReg.status, 400);

  const users = [
    { name: 'Admin User', email: 'admin@mongo.org', password: 'Password@123', role: 'admin' },
    { name: 'Coord One', email: 'coord1@mongo.org', password: 'Password@123', role: 'ngo_coordinator' },
    { name: 'Coord Two', email: 'coord2@mongo.org', password: 'Password@123', role: 'ngo_coordinator' },
    { name: 'Donor One', email: 'donor1@mongo.org', password: 'Password@123', role: 'donor' },
    { name: 'Donor Two', email: 'donor2@mongo.org', password: 'Password@123', role: 'donor' },
  ];

  for (const u of users) {
    const res = await request('/auth/register', { method: 'POST', body: u });
    assert.equal(res.status, 201);
    assert.equal(res.data.data.user.passwordHash, undefined);
  }

  const dup = await request('/auth/register', { method: 'POST', body: users[0] });
  assert.equal(dup.status, 409);

  const badLogin = await request('/auth/login', {
    method: 'POST',
    body: { email: 'admin@mongo.org', password: 'WrongPassword' },
  });
  assert.equal(badLogin.status, 401);

  adminToken = (
    await request('/auth/login', { method: 'POST', body: { email: 'admin@mongo.org', password: 'Password@123' } })
  ).data.data.token;
  coordinatorToken = (
    await request('/auth/login', { method: 'POST', body: { email: 'coord1@mongo.org', password: 'Password@123' } })
  ).data.data.token;
  otherCoordinatorToken = (
    await request('/auth/login', { method: 'POST', body: { email: 'coord2@mongo.org', password: 'Password@123' } })
  ).data.data.token;
  donorToken = (
    await request('/auth/login', { method: 'POST', body: { email: 'donor1@mongo.org', password: 'Password@123' } })
  ).data.data.token;
  otherDonorToken = (
    await request('/auth/login', { method: 'POST', body: { email: 'donor2@mongo.org', password: 'Password@123' } })
  ).data.data.token;

  const noToken = await request('/auth/me');
  assert.equal(noToken.status, 401);

  const expiredToken = jwt.sign({ id: '000000000000000000000001', role: 'admin', email: 'a@b.com' }, env.jwtSecret, {
    expiresIn: '-10s',
  });
  const expiredRes = await request('/auth/me', { token: expiredToken });
  assert.equal(expiredRes.status, 401);
});

test('NGOs: Mongoose CRUD, populate, duplicate 409, RBAC, and admin verification', async () => {
  const donorCreate = await request('/ngos', {
    method: 'POST',
    token: donorToken,
    body: {
      name: 'Blocked NGO',
      registrationNumber: 'REG-M-999',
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
      registrationNumber: 'REG-M-01',
      email: 'contact@sevawater.org',
      city: 'Hyderabad',
      description: 'Providing clean water and sanitation.',
    },
  });
  assert.equal(createVerified.status, 201);
  assert.equal(createVerified.data.data.isVerified, false);
  assert.equal(createVerified.data.data.coordinator.name, 'Coord One');
  verifiedNgoId = createVerified.data.data._id;

  const dupReg = await request('/ngos', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      name: 'Dup Trust',
      registrationNumber: 'REG-M-01',
      email: 'dup@ngo.org',
      city: 'Hyderabad',
      description: 'Duplicate registration number.',
    },
  });
  assert.equal(dupReg.status, 409);

  const createUnverified = await request('/ngos', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      name: 'Pending Relief',
      registrationNumber: 'REG-M-02',
      email: 'pending@ngo.org',
      city: 'Pune',
      description: 'Pending admin verification.',
    },
  });
  assert.equal(createUnverified.status, 201);
  unverifiedNgoId = createUnverified.data.data._id;

  const coordVerify = await request(`/ngos/${verifiedNgoId}/verify`, {
    method: 'PATCH',
    token: coordinatorToken,
    body: { verificationStatus: 'verified' },
  });
  assert.equal(coordVerify.status, 403);

  const adminVerify = await request(`/ngos/${verifiedNgoId}/verify`, {
    method: 'PATCH',
    token: adminToken,
    body: { verificationStatus: 'verified' },
  });
  assert.equal(adminVerify.status, 200);
  assert.equal(adminVerify.data.data.isVerified, true);

  const otherCoordEdit = await request(`/ngos/${verifiedNgoId}`, {
    method: 'PUT',
    token: otherCoordinatorToken,
    body: { city: 'Mumbai' },
  });
  assert.equal(otherCoordEdit.status, 403);
});

test('Campaigns: verified NGO gate, ObjectId validation, and Phase 2 Query API (search/filter/sort/pagination)', async () => {
  const unverifiedAttempt = await request('/campaigns', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      ngoId: unverifiedNgoId,
      title: 'Blocked Unverified Campaign',
      description: 'Cannot go live without verification.',
      cause: 'Health',
      city: 'Pune',
      targetAmount: 10000,
      startDate: '2026-12-01',
      endDate: '2027-02-01',
    },
  });
  assert.equal(unverifiedAttempt.status, 403);

  const c1 = await request('/campaigns', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      ngoId: verifiedNgoId,
      title: 'Clean Water Drive 2027',
      description: 'Rainwater harvesting and RO stations.',
      cause: 'Clean Water',
      city: 'Hyderabad',
      targetAmount: 10000,
      startDate: '2026-12-01',
      endDate: '2027-05-01',
    },
  });
  assert.equal(c1.status, 201);
  campaignId = c1.data.data._id;

  const c2 = await request('/campaigns', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      ngoId: verifiedNgoId,
      title: 'Urban School Water Filters',
      description: 'Clean drinking water in government schools.',
      cause: 'Clean Water',
      city: 'Warangal',
      targetAmount: 20000,
      startDate: '2026-12-05',
      endDate: '2027-03-15',
    },
  });
  assert.equal(c2.status, 201);
  campaign2Id = c2.data.data._id;

  const c3 = await request('/campaigns', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      ngoId: verifiedNgoId,
      title: 'Rural STEM Classrooms',
      description: 'Tablets and solar kits for high schools.',
      cause: 'Education',
      city: 'Hyderabad',
      targetAmount: 50000,
      startDate: '2026-12-10',
      endDate: '2027-08-01',
    },
  });
  assert.equal(c3.status, 201);
  campaign3Id = c3.data.data._id;

  // Donate to c1 (5000 / 10000 = 50%) and c2 (2000 / 20000 = 10%) and c3 (40000 / 50000 = 80%)
  const d1 = await request('/donations', {
    method: 'POST',
    token: donorToken,
    body: { campaignId, amount: 5000, paymentMethod: 'upi', message: 'Water support' },
  });
  assert.equal(d1.status, 201);
  donationId = d1.data.data.donation._id;
  receiptId = d1.data.data.receipt._id;

  const d2 = await request('/donations', {
    method: 'POST',
    token: donorToken,
    body: { campaignId: campaign2Id, amount: 2000, paymentMethod: 'card', message: 'Filter support' },
  });
  assert.equal(d2.status, 201);

  const d3 = await request('/donations', {
    method: 'POST',
    token: donorToken,
    body: { campaignId: campaign3Id, amount: 40000, paymentMethod: 'netbanking', message: 'STEM support' },
  });
  assert.equal(d3.status, 201);

  // Unprotected query endpoint must return 401
  const unauthQuery = await request('/campaigns?search=water');
  assert.equal(unauthQuery.status, 401);

  // Invalid ObjectId returns 400
  const badObjId = await request('/campaigns/not-an-object-id', { token: donorToken });
  assert.equal(badObjId.status, 400);

  // Missing ObjectId returns 404
  const notFound = await request('/campaigns/000000000000000000000001', { token: donorToken });
  assert.equal(notFound.status, 404);

  // Case-insensitive title search + cause filter
  const searchWater = await request('/campaigns?search=WATER&cause=clean%20water', { token: donorToken });
  assert.equal(searchWater.status, 200);
  assert.equal(searchWater.data.data.length, 2);
  assert.ok(searchWater.data.data[0].ngo.name === 'Seva Water Trust');

  // City filter + percent-funded range filter (c1 is 50%, c3 is 80%)
  const cityPercent = await request(
    '/campaigns?city=hyderabad&minPercentFunded=40&maxPercentFunded=60',
    { token: donorToken }
  );
  assert.equal(cityPercent.status, 200);
  assert.equal(cityPercent.data.data.length, 1);
  assert.equal(cityPercent.data.data[0].title, 'Clean Water Drive 2027');
  assert.equal(cityPercent.data.data[0].percentFunded, 50);

  // Sorting by target asc + pagination
  const sortedPage1 = await request('/campaigns?sortBy=target&order=asc&page=1&limit=2', {
    token: donorToken,
  });
  assert.equal(sortedPage1.status, 200);
  assert.equal(sortedPage1.data.data.length, 2);
  assert.equal(sortedPage1.data.data[0].targetAmount, 10000);
  assert.equal(sortedPage1.data.data[1].targetAmount, 20000);
  assert.equal(sortedPage1.data.meta.total, 3);
  assert.equal(sortedPage1.data.meta.totalPages, 2);
  assert.equal(sortedPage1.data.meta.hasNextPage, true);

  const sortedPage2 = await request('/campaigns?sortBy=raisedAmount&order=desc&page=2&limit=2', {
    token: donorToken,
  });
  assert.equal(sortedPage2.status, 200);
  assert.equal(sortedPage2.data.data.length, 1);
  assert.equal(sortedPage2.data.data[0].raisedAmount, 2000);


  // Combined percent-funded filters with pagination
  const filteredPage = await request(
    '/campaigns?minPercentFunded=40&maxPercentFunded=90&page=1&limit=1',
    { token: donorToken }
  );

  assert.equal(filteredPage.status, 200);
  assert.equal(filteredPage.data.data.length, 1);
  assert.equal(filteredPage.data.meta.total, 2);
  assert.equal(filteredPage.data.meta.totalPages, 2);
  assert.equal(filteredPage.data.meta.hasNextPage, true);
  assert.ok(filteredPage.data.data[0].percentFunded >= 40);
  assert.ok(filteredPage.data.data[0].percentFunded <= 90);


  // Sort by endDate asc
  const sortEnd = await request('/campaigns?sortBy=endDate&order=asc', { token: donorToken });

  assert.equal(sortEnd.status, 200);
  assert.equal(sortEnd.data.data[0].title, 'Urban School Water Filters');

  // Invalid query params return 400
  const badQuery = await request('/campaigns?sortBy=unknownField&minPercentFunded=90&maxPercentFunded=10', {
    token: donorToken,
  });
  assert.equal(badQuery.status, 400);

  // Campaign details populate
  const details = await request(`/campaigns/${campaignId}/details`, { token: donorToken });
  assert.equal(details.status, 200);
  assert.equal(details.data.data.ngo.name, 'Seva Water Trust');
  assert.equal(details.data.data.totalDonations, 1);
});

test('Donations, Receipts (fs/promises), Campaign Updates, and CSV Streams (MongoDB)', async () => {
  const coordDonate = await request('/donations', {
    method: 'POST',
    token: coordinatorToken,
    body: { campaignId, amount: 500 },
  });
  assert.equal(coordDonate.status, 403);

  const campDonations = await request(`/donations/campaign/${campaignId}`, {
    token: coordinatorToken,
  });
  assert.equal(campDonations.status, 200);
  assert.equal(campDonations.data.data.length, 1);
  assert.equal(campDonations.data.data[0].donor.email, 'donor1@mongo.org');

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

  const receiptFile = await request(`/receipts/${receiptId}/file`, { token: donorToken });
  assert.equal(receiptFile.status, 200);
  assert.match(receiptFile.data.data.content, /NGO DONATION OFFICIAL RECEIPT/);

  const updateRes = await request('/campaign-updates', {
    method: 'POST',
    token: coordinatorToken,
    body: {
      campaignId,
      title: 'Filtration Units Shipped',
      content: 'All 10 filtration units dispatched to Hyderabad sites.',
      milestonePercent: 50,
    },
  });
  assert.equal(updateRes.status, 201);
  updateId = updateRes.data.data._id;

  const updatesList = await request(`/campaign-updates/campaign/${campaignId}`, { token: donorToken });
  assert.equal(updatesList.status, 200);
  assert.equal(updatesList.data.data.length, 1);

  const csvExport = await request(`/campaigns/${campaignId}/donations/export`, {
    token: coordinatorToken,
  });
  assert.equal(csvExport.status, 200);
  assert.match(csvExport.data, /d\*\*\*1@mongo\.org/);
  assert.doesNotMatch(csvExport.data, /donor1@mongo\.org/);

  const csvFileMask = await request(`/campaigns/${campaignId}/donations/mask-csv`, {
    method: 'POST',
    token: coordinatorToken,
    body: { inputFile: 'sample_donations.csv' },
  });
  assert.equal(csvFileMask.status, 200);
  assert.equal(csvFileMask.data.data.totalRows, 10);
  assert.equal(csvFileMask.data.data.validRows, 6);
  assert.equal(csvFileMask.data.data.badRowsCount, 4);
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

  // Verify 500 central error-handler path writes to logs/error.log and returns uniform JSON
  const originalNgoFind = Ngo.find;
  Ngo.find = () => {
    throw new Error('Simulated unexpected database failure');
  };
  try {
    const serverErrorRes = await request('/ngos', { token: adminToken });
    assert.equal(serverErrorRes.status, 500);
    assert.deepEqual(serverErrorRes.data, {
      success: false,
      message: 'Internal server error',
    });
  } finally {
    Ngo.find = originalNgoFind;
  }

  const errorLog = await fs.readFile(path.join(env.logDir, 'error.log'), 'utf8');
  assert.match(errorLog, /status=404/);
  assert.match(errorLog, /status=500/);
  assert.match(errorLog, /status=500 \| message=Internal server error \| stack=Error: Simulated unexpected database failure/);
});
