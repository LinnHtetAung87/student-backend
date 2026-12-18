import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    startServer, request, seedAdmin, seedUser, seedDepartment, seedStudent,
    tokenFor, resetFakeDb, MODELS,
} from './helpers/http.js';

let server; let base; let adminToken; let dep;
let userA; let studentA; let tokenA;
let userB; let studentB; let tokenB;

before(async () => { ({ server, base } = await startServer()); });
after(() => server.close());
beforeEach(async () => {
    resetFakeDb();
    adminToken = tokenFor(await seedAdmin());
    dep = await seedDepartment();
    userA = await seedUser({ name: 'A', email: 'a@example.com' });
    studentA = await seedStudent({ user: userA, department: dep, studentId: 'STU-A' });
    tokenA = tokenFor(userA);
    userB = await seedUser({ name: 'B', email: 'b@example.com' });
    studentB = await seedStudent({ user: userB, department: dep, studentId: 'STU-B' });
    tokenB = tokenFor(userB);
});

const leaveBody = (overrides = {}) => ({
    leaveType: 'Sick Leave', startDate: '2027-01-10', endDate: '2027-01-12',
    reason: 'Flu', ...overrides,
});

test('student can apply for own leave; status starts Pending even if body says Approved', async () => {
    const res = await request(base, 'POST', '/api/leave/add', {
        token: tokenA, body: leaveBody({ userId: String(userA._id), status: 'Approved' }),
    });
    assert.equal(res.status, 200);
    const leaves = await MODELS.Leave.find();
    assert.equal(leaves.length, 1);
    assert.equal(leaves[0].status, 'Pending');
    assert.equal(String(leaves[0].studentId), String(studentA._id));
});

test('student cannot apply for leave for someone else', async () => {
    const res = await request(base, 'POST', '/api/leave/add', {
        token: tokenA, body: leaveBody({ userId: String(userB._id) }),
    });
    assert.equal(res.status, 403);
    assert.equal(await MODELS.Leave.countDocuments(), 0);
});

test('leave validation: type, dates, reason', async () => {
    const cases = [
        leaveBody({ leaveType: 'Vacation' }),
        leaveBody({ startDate: 'nope' }),
        leaveBody({ startDate: '2027-01-12', endDate: '2027-01-10' }),
        leaveBody({ reason: '  ' }),
        leaveBody({ endDate: undefined }),
    ];
    for (const body of cases) {
        const res = await request(base, 'POST', '/api/leave/add', { token: tokenA, body });
        assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(await MODELS.Leave.countDocuments(), 0);
});

test('getLeave: student sees own, cannot spoof role=admin to see others', async () => {
    await request(base, 'POST', '/api/leave/add', { token: tokenA, body: leaveBody() });
    await request(base, 'POST', '/api/leave/add', { token: tokenB, body: leaveBody({ reason: 'B leave' }) });

    const own = await request(base, 'GET', `/api/leave/${userA._id}/student`, { token: tokenA });
    assert.equal(own.status, 200);
    assert.equal(own.json.leaves.length, 1);
    assert.equal(own.json.leaves[0].reason, 'Flu');

    // Spoofed role + other student's id must not leak B's leaves.
    const spoof = await request(base, 'GET', `/api/leave/${studentB._id}/admin`, { token: tokenA });
    assert.equal(spoof.status, 403);
    const spoof2 = await request(base, 'GET', `/api/leave/${userB._id}/student`, { token: tokenA });
    assert.equal(spoof2.status, 403);

    // Admin uses student id (frontend shape) and can also use user id.
    const adminView = await request(base, 'GET', `/api/leave/${studentB._id}/admin`, { token: adminToken });
    assert.equal(adminView.status, 200);
    assert.equal(adminView.json.leaves.length, 1);
    const adminByUser = await request(base, 'GET', `/api/leave/${userB._id}/admin`, { token: adminToken });
    assert.equal(adminByUser.json.leaves.length, 1);

    assert.equal((await request(base, 'GET', '/api/leave/not-an-id/admin', { token: adminToken })).status, 400);
    assert.equal((await request(base, 'GET', '/api/leave/64b64c2f4f1a2b3c4d5e6f70/admin', { token: adminToken })).status, 404);
});

test('leave list (all) is admin-only; detail enforces ownership', async () => {
    const created = await request(base, 'POST', '/api/leave/add', { token: tokenA, body: leaveBody() });
    const leaveId = created.json.leave._id;

    assert.equal((await request(base, 'GET', '/api/leave', { token: tokenA })).status, 403);
    const all = await request(base, 'GET', '/api/leave', { token: adminToken });
    assert.equal(all.status, 200);
    assert.equal(all.json.leaves.length, 1);
    assert.equal(all.json.leaves[0].studentId.userId.name, 'A');
    assert.equal(all.json.leaves[0].studentId.department.dep_name, 'Computer Science');

    assert.equal((await request(base, 'GET', `/api/leave/detail/${leaveId}`, { token: tokenA })).status, 200);
    assert.equal((await request(base, 'GET', `/api/leave/detail/${leaveId}`, { token: tokenB })).status, 403);
    assert.equal((await request(base, 'GET', `/api/leave/detail/${leaveId}`, { token: adminToken })).status, 200);
    assert.equal((await request(base, 'GET', '/api/leave/detail/nope', { token: adminToken })).status, 400);
    assert.equal((await request(base, 'GET', '/api/leave/detail/64b64c2f4f1a2b3c4d5e6f70', { token: adminToken })).status, 404);
});

test('only admin can approve/reject leave, status must be valid enum', async () => {
    const created = await request(base, 'POST', '/api/leave/add', { token: tokenA, body: leaveBody() });
    const leaveId = created.json.leave._id;

    const selfApprove = await request(base, 'PUT', `/api/leave/${leaveId}`, {
        token: tokenA, body: { status: 'Approved' },
    });
    assert.equal(selfApprove.status, 403);

    const badStatus = await request(base, 'PUT', `/api/leave/${leaveId}`, {
        token: adminToken, body: { status: 'Hacked' },
    });
    assert.equal(badStatus.status, 400);

    const approved = await request(base, 'PUT', `/api/leave/${leaveId}`, {
        token: adminToken, body: { status: 'Approved' },
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.json.leave.status, 'Approved');

    assert.equal((await request(base, 'PUT', '/api/leave/64b64c2f4f1a2b3c4d5e6f70', {
        token: adminToken, body: { status: 'Approved' },
    })).status, 404);
});

test('salary: admin adds with decimal-preserving net calculation', async () => {
    const res = await request(base, 'POST', '/api/salary/add', {
        token: adminToken,
        body: {
            studentId: String(studentA._id), basicSalary: '1000.50',
            allowances: 100.25, deductions: 50.10, payDate: '2027-01-31',
        },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.salary.netSalary, 1050.65);
});

test('salary: student cannot add; validation errors are 400/404', async () => {
    const body = { studentId: String(studentA._id), basicSalary: 100, payDate: '2027-01-31' };
    assert.equal((await request(base, 'POST', '/api/salary/add', { token: tokenA, body })).status, 403);
    const cases = [
        { ...body, studentId: 'nope' },
        { ...body, basicSalary: -1 },
        { ...body, basicSalary: 'abc' },
        { ...body, allowances: -5 },
        { ...body, payDate: 'not-a-date' },
        { studentId: String(studentA._id), payDate: '2027-01-31' },
    ];
    for (const bad of cases) {
        const res = await request(base, 'POST', '/api/salary/add', { token: adminToken, body: bad });
        assert.equal(res.status, 400, JSON.stringify(bad));
    }
    const missingStudent = await request(base, 'POST', '/api/salary/add', {
        token: adminToken, body: { ...body, studentId: '64b64c2f4f1a2b3c4d5e6f70' },
    });
    assert.equal(missingStudent.status, 404);
    assert.equal(await MODELS.Salary.countDocuments(), 0);
});

test('getSalary: own records only, role spoofing blocked', async () => {
    await request(base, 'POST', '/api/salary/add', {
        token: adminToken,
        body: { studentId: String(studentB._id), basicSalary: 2000, payDate: '2027-01-31' },
    });
    const own = await request(base, 'GET', `/api/salary/${userA._id}/student`, { token: tokenA });
    assert.equal(own.status, 200);
    assert.equal(own.json.salary.length, 0);

    const spoof = await request(base, 'GET', `/api/salary/${studentB._id}/admin`, { token: tokenA });
    assert.equal(spoof.status, 403);

    const adminView = await request(base, 'GET', `/api/salary/${studentB._id}/admin`, { token: adminToken });
    assert.equal(adminView.status, 200);
    assert.equal(adminView.json.salary.length, 1);
    assert.equal(adminView.json.salary[0].studentId.studentId, 'STU-B');
});

test('dashboard summary is admin-only and aggregates correctly', async () => {
    await request(base, 'POST', '/api/leave/add', { token: tokenA, body: leaveBody() });
    const created = await request(base, 'POST', '/api/leave/add', { token: tokenB, body: leaveBody() });
    await request(base, 'PUT', `/api/leave/${created.json.leave._id}`, {
        token: adminToken, body: { status: 'Approved' },
    });

    assert.equal((await request(base, 'GET', '/api/dashboard/summary', { token: tokenA })).status, 403);
    assert.equal((await request(base, 'GET', '/api/dashboard/summary')).status, 401);

    const res = await request(base, 'GET', '/api/dashboard/summary', { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.totalStudents, 2);
    assert.equal(res.json.totalDepartments, 1);
    assert.equal(res.json.totalSalary, 2000);
    assert.deepEqual(res.json.leaveSummary, { appliedFor: 2, approved: 1, rejected: 0, pending: 1 });
});
