import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    startServer, request, seedAdmin, seedUser, seedDepartment, seedStudent,
    tokenFor, resetFakeDb, MODELS,
} from './helpers/http.js';

let server; let base; let adminToken; let dep;
before(async () => { ({ server, base } = await startServer()); });
after(() => server.close());
beforeEach(async () => {
    resetFakeDb();
    adminToken = tokenFor(await seedAdmin());
    dep = await seedDepartment();
});

const validStudent = (overrides = {}) => ({
    name: 'Aye Chan', email: 'aye@example.com', studentId: 'STU-100',
    dob: '2004-05-01', gender: 'Female', maritalStatus: 'Single',
    designation: 'Student', department: String(dep._id),
    salary: 500, password: 'student-pass', role: 'student',
    ...overrides,
});

test('admin can add a student who can then log in', async () => {
    const res = await request(base, 'POST', '/api/student/add', { token: adminToken, body: validStudent() });
    assert.equal(res.status, 200);
    const login = await request(base, 'POST', '/api/auth/login', {
        body: { email: 'aye@example.com', password: 'student-pass' },
    });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.role, 'student');
});

test('add-student forces role=student even if body says admin', async () => {
    const res = await request(base, 'POST', '/api/student/add', {
        token: adminToken, body: validStudent({ role: 'admin' }),
    });
    assert.equal(res.status, 200);
    const user = await MODELS.User.findOne({ email: 'aye@example.com' });
    assert.equal(user.role, 'student');
});

test('student role cannot add/update/list students', async () => {
    const user = await seedUser({ email: 's1@example.com' });
    const student = await seedStudent({ user, department: dep });
    const token = tokenFor(user);
    assert.equal((await request(base, 'POST', '/api/student/add', { token, body: validStudent() })).status, 403);
    assert.equal((await request(base, 'PUT', `/api/student/${student._id}`, { token, body: { name: 'Hacked' } })).status, 403);
    assert.equal((await request(base, 'GET', '/api/student', { token })).status, 403);
    assert.equal((await request(base, 'GET', '/api/student/export/csv', { token })).status, 403);
    assert.equal((await request(base, 'GET', '/api/student')).status, 401);
});

test('add-student validation errors are 400 and create nothing', async () => {
    const cases = [
        validStudent({ name: '' }),
        validStudent({ email: 'not-an-email' }),
        validStudent({ password: '123' }),
        validStudent({ department: 'not-an-id' }),
        validStudent({ department: '64b64c2f4f1a2b3c4d5e6f70' }),
        validStudent({ salary: -5 }),
        validStudent({ salary: 'lots' }),
        validStudent({ dob: 'not-a-date' }),
        validStudent({ studentId: '' }),
    ];
    for (const body of cases) {
        const res = await request(base, 'POST', '/api/student/add', { token: adminToken, body });
        assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(await MODELS.Student.countDocuments(), 0);
    assert.equal(await MODELS.User.countDocuments(), 1); // only admin
});

test('duplicate email or studentId is 400 with no orphan user left behind', async () => {
    await request(base, 'POST', '/api/student/add', { token: adminToken, body: validStudent() });
    const dupEmail = await request(base, 'POST', '/api/student/add', {
        token: adminToken, body: validStudent({ studentId: 'STU-101', email: 'AYE@example.com' }),
    });
    assert.equal(dupEmail.status, 400);
    const dupId = await request(base, 'POST', '/api/student/add', {
        token: adminToken, body: validStudent({ email: 'other@example.com' }),
    });
    assert.equal(dupId.status, 400);
    assert.equal(await MODELS.User.countDocuments(), 2); // admin + one student
    assert.equal(await MODELS.Student.countDocuments(), 1);
});

test('getStudent: admin by student id or user id; student only own profile', async () => {
    const user = await seedUser({ email: 'own@example.com' });
    const other = await seedUser({ email: 'other@example.com' });
    const student = await seedStudent({ user, department: dep });
    await seedStudent({ user: other, department: dep, studentId: 'STU-002' });

    const byStudentId = await request(base, 'GET', `/api/student/${student._id}`, { token: adminToken });
    assert.equal(byStudentId.status, 200);
    assert.equal(byStudentId.json.student.userId.email, 'own@example.com');
    assert.equal(byStudentId.json.student.userId.password, undefined);

    const byUserId = await request(base, 'GET', `/api/student/${user._id}`, { token: tokenFor(user) });
    assert.equal(byUserId.status, 200);

    const othersProfile = await request(base, 'GET', `/api/student/${other._id}`, { token: tokenFor(user) });
    assert.equal(othersProfile.status, 403);

    assert.equal((await request(base, 'GET', '/api/student/not-an-id', { token: adminToken })).status, 400);
    assert.equal((await request(base, 'GET', '/api/student/64b64c2f4f1a2b3c4d5e6f70', { token: adminToken })).status, 404);
});

test('updateStudent validates and persists', async () => {
    const user = await seedUser({ email: 'upd@example.com' });
    const student = await seedStudent({ user, department: dep });
    const res = await request(base, 'PUT', `/api/student/${student._id}`, {
        token: adminToken,
        body: { name: 'New Name', maritalStatus: 'Married', designation: 'TA', salary: 750, department: String(dep._id) },
    });
    assert.equal(res.status, 200);
    const after = await request(base, 'GET', `/api/student/${student._id}`, { token: adminToken });
    assert.equal(after.json.student.userId.name, 'New Name');
    assert.equal(after.json.student.salary, 750);

    assert.equal((await request(base, 'PUT', `/api/student/${student._id}`, {
        token: adminToken, body: { salary: -1 },
    })).status, 400);
    assert.equal((await request(base, 'PUT', '/api/student/64b64c2f4f1a2b3c4d5e6f70', {
        token: adminToken, body: { name: 'X' },
    })).status, 404);
});

test('student list: search, department filter and pagination', async () => {
    const dep2 = await seedDepartment({ dep_name: 'Physics' });
    for (let i = 0; i < 5; i += 1) {
        const user = await seedUser({ name: `Person ${i}`, email: `person${i}@example.com` });
        await seedStudent({ user, department: i < 3 ? dep : dep2, studentId: `STU-20${i}` });
    }
    const all = await request(base, 'GET', '/api/student', { token: adminToken });
    assert.equal(all.json.students.length, 5);
    assert.equal(all.json.total, 5);

    const search = await request(base, 'GET', '/api/student?search=person3', { token: adminToken });
    assert.equal(search.json.students.length, 1);
    assert.equal(search.json.students[0].studentId, 'STU-203');

    const searchByName = await request(base, 'GET', '/api/student?search=Person%201', { token: adminToken });
    assert.equal(searchByName.json.students.length, 1);

    const filtered = await request(base, 'GET', `/api/student?department=${dep2._id}`, { token: adminToken });
    assert.equal(filtered.json.students.length, 2);

    const page1 = await request(base, 'GET', '/api/student?page=1&limit=2', { token: adminToken });
    assert.equal(page1.json.students.length, 2);
    assert.equal(page1.json.total, 5);
    assert.equal(page1.json.totalPages, 3);
    const page3 = await request(base, 'GET', '/api/student?page=3&limit=2', { token: adminToken });
    assert.equal(page3.json.students.length, 1);
    const ids = new Set([...page1.json.students, ...page3.json.students].map(s => s._id));
    assert.equal(ids.size, 3);

    const badDep = await request(base, 'GET', '/api/student?department=nope', { token: adminToken });
    assert.equal(badDep.status, 400);
});

test('students by department endpoint', async () => {
    const user = await seedUser({ email: 'bydep@example.com' });
    await seedStudent({ user, department: dep });
    const res = await request(base, 'GET', `/api/student/department/${dep._id}`, { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.students.length, 1);
    assert.equal((await request(base, 'GET', '/api/student/department/nope', { token: adminToken })).status, 400);
});

test('CSV export returns escaped rows for admin', async () => {
    const user = await seedUser({ name: '=Formula, "Quoted"', email: 'csv@example.com' });
    await seedStudent({ user, department: dep, studentId: 'STU-CSV' });
    const res = await request(base, 'GET', '/api/student/export/csv', { token: adminToken });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/csv/);
    const lines = res.text.trim().split('\n');
    assert.equal(lines[0], 'studentId,name,email,department,designation,gender,maritalStatus,dob,salary');
    assert.equal(lines.length, 2);
    assert.ok(lines[1].includes('"STU-CSV"'));
    assert.ok(lines[1].includes('"\'=Formula, ""Quoted"""'));
    assert.ok(!res.text.includes('password'));
});

test('non-image upload is rejected with 400 JSON, not HTML 500', async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries(validStudent())) form.append(k, String(v));
    form.append('image', new Blob(['not an image'], { type: 'text/plain' }), 'evil.txt');
    const res = await fetch(`${base}/api/student/add`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: form,
    });
    assert.equal(res.status, 400);
    const json = await res.json();
    assert.equal(json.success, false);
    assert.equal(await MODELS.Student.countDocuments(), 0);
});

test('plural /api/departments alias works (frontend compatibility)', async () => {
    const res = await request(base, 'GET', '/api/departments', { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.json.departments.length, 1);
});
