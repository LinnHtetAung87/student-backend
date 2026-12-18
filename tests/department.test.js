import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
    startServer, request, seedAdmin, seedUser, seedDepartment, seedStudent,
    tokenFor, resetFakeDb, MODELS,
} from './helpers/http.js';

let server; let base; let admin; let adminToken; let studentToken;
before(async () => { ({ server, base } = await startServer()); });
after(() => server.close());
beforeEach(async () => {
    resetFakeDb();
    admin = await seedAdmin();
    adminToken = tokenFor(admin);
    const student = await seedUser({ email: 'student@example.com' });
    studentToken = tokenFor(student);
});

test('department CRUD happy path', async () => {
    const created = await request(base, 'POST', '/api/department/add', {
        token: adminToken, body: { dep_name: 'Mathematics', description: 'Maths' },
    });
    assert.equal(created.status, 200);
    const id = created.json.department._id;

    const list = await request(base, 'GET', '/api/department', { token: adminToken });
    assert.equal(list.json.departments.length, 1);

    const one = await request(base, 'GET', `/api/department/${id}`, { token: adminToken });
    assert.equal(one.json.department.dep_name, 'Mathematics');

    const updated = await request(base, 'PUT', `/api/department/${id}`, {
        token: adminToken, body: { dep_name: 'Applied Mathematics', description: 'Updated' },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.updateDep.dep_name, 'Applied Mathematics');

    const deleted = await request(base, 'DELETE', `/api/department/${id}`, { token: adminToken });
    assert.equal(deleted.status, 200);
    const afterDelete = await request(base, 'GET', '/api/department', { token: adminToken });
    assert.equal(afterDelete.json.departments.length, 0);
});

test('department writes require admin; reads require auth', async () => {
    const dep = await seedDepartment();
    for (const [method, path, body] of [
        ['POST', '/api/department/add', { dep_name: 'X' }],
        ['PUT', `/api/department/${dep._id}`, { dep_name: 'X' }],
        ['DELETE', `/api/department/${dep._id}`, undefined],
    ]) {
        const asStudent = await request(base, method, path, { token: studentToken, body });
        assert.equal(asStudent.status, 403, `${method} ${path} as student`);
        const anon = await request(base, method, path, { body });
        assert.equal(anon.status, 401, `${method} ${path} anon`);
    }
    const anonList = await request(base, 'GET', '/api/department');
    assert.equal(anonList.status, 401);
    const studentList = await request(base, 'GET', '/api/department', { token: studentToken });
    assert.equal(studentList.status, 200);
});

test('department validation: empty name is 400 (require-typo regression)', async () => {
    for (const body of [{}, { dep_name: '' }, { dep_name: '   ' }, { description: 'no name' }]) {
        const res = await request(base, 'POST', '/api/department/add', { token: adminToken, body });
        assert.equal(res.status, 400, JSON.stringify(body));
    }
    const dep = await seedDepartment();
    const badUpdate = await request(base, 'PUT', `/api/department/${dep._id}`, {
        token: adminToken, body: { dep_name: '' },
    });
    assert.equal(badUpdate.status, 400);
});

test('department invalid id is 400 and missing id is 404 (not 500/200-null)', async () => {
    const missing = '64b64c2f4f1a2b3c4d5e6f70';
    for (const [method, path, body] of [
        ['GET', '/api/department/not-an-id', undefined],
        ['PUT', '/api/department/not-an-id', { dep_name: 'X' }],
        ['DELETE', '/api/department/not-an-id', undefined],
    ]) {
        const res = await request(base, method, path, { token: adminToken, body });
        assert.equal(res.status, 400, `${method} invalid`);
    }
    for (const [method, path, body] of [
        ['GET', `/api/department/${missing}`, undefined],
        ['PUT', `/api/department/${missing}`, { dep_name: 'X' }],
        ['DELETE', `/api/department/${missing}`, undefined],
    ]) {
        const res = await request(base, method, path, { token: adminToken, body });
        assert.equal(res.status, 404, `${method} missing`);
    }
});

test('deleting a department cascades to students, leaves, salaries AND user accounts', async () => {
    const dep = await seedDepartment();
    const user = await seedUser({ email: 'cascade@example.com' });
    const student = await seedStudent({ user, department: dep });
    await new MODELS.Leave({
        studentId: student._id, leaveType: 'Sick Leave',
        startDate: new Date(), endDate: new Date(), reason: 'flu',
    }).save();
    await new MODELS.Salary({
        studentId: student._id, basicSalary: 100, netSalary: 100, payDate: new Date(),
    }).save();

    const res = await request(base, 'DELETE', `/api/department/${dep._id}`, { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(await MODELS.Student.countDocuments(), 0);
    assert.equal(await MODELS.Leave.countDocuments(), 0);
    assert.equal(await MODELS.Salary.countDocuments(), 0);
    // The student's login account must not be orphaned.
    assert.equal(await MODELS.User.findOne({ email: 'cascade@example.com' }), null);
    // Admin + the beforeEach student remain.
    assert.equal(await MODELS.User.countDocuments(), 2);
});
