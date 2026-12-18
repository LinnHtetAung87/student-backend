import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
    startServer, request, seedAdmin, tokenFor, hash, resetFakeDb, MODELS,
} from './helpers/http.js';

/**
 * Synthetic load: 300 students across 3 departments, exercised through the
 * real HTTP API against the in-memory model layer (never production).
 */
let server; let base; let adminToken;
const TOTAL = 300;

before(async () => {
    resetFakeDb();
    ({ server, base } = await startServer());
    adminToken = tokenFor(await seedAdmin());
    const sharedHash = await hash('student-pass');
    const deps = [];
    for (const name of ['CS', 'Physics', 'Maths']) {
        const dep = new MODELS.Department({ dep_name: name });
        await dep.save();
        deps.push(dep);
    }
    for (let i = 0; i < TOTAL; i += 1) {
        const user = new MODELS.User({
            name: `Synthetic Student ${i}`,
            email: `synthetic${i}@example.com`,
            password: sharedHash,
            role: 'student',
        });
        await user.save();
        const student = new MODELS.Student({
            userId: user._id,
            studentId: `SYN-${String(i).padStart(4, '0')}`,
            department: deps[i % 3]._id,
            salary: 500 + i,
            designation: i % 10 === 0 ? 'Teaching Assistant' : 'Student',
        });
        await student.save();
    }
});
after(() => server.close());

test('300 synthetic students: list, pagination and totals', async () => {
    const all = await request(base, 'GET', '/api/student', { token: adminToken });
    assert.equal(all.json.total, TOTAL);
    assert.equal(all.json.students.length, TOTAL);

    const seen = new Set();
    for (let page = 1; page <= 6; page += 1) {
        const res = await request(base, 'GET', `/api/student?page=${page}&limit=50`, { token: adminToken });
        assert.equal(res.json.students.length, 50);
        assert.equal(res.json.totalPages, 6);
        for (const s of res.json.students) seen.add(s.studentId);
    }
    assert.equal(seen.size, TOTAL);
});

test('300 synthetic students: search and department filter', async () => {
    const byId = await request(base, 'GET', '/api/student?search=SYN-0299', { token: adminToken });
    assert.equal(byId.json.students.length, 1);
    const byDesignation = await request(base, 'GET', '/api/student?search=Teaching%20Assistant', { token: adminToken });
    assert.equal(byDesignation.json.total, 30);
    const deps = await request(base, 'GET', '/api/department', { token: adminToken });
    const cs = deps.json.departments.find(d => d.dep_name === 'CS');
    const filtered = await request(base, 'GET', `/api/student?department=${cs._id}`, { token: adminToken });
    assert.equal(filtered.json.total, 100);
});

test('300 synthetic students: CSV export has one row per student', async () => {
    const res = await request(base, 'GET', '/api/student/export/csv', { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.text.trim().split('\n').length, TOTAL + 1);
});

test('60 concurrent synthetic logins all succeed; 30 concurrent wrong passwords all 401', async () => {
    const logins = await Promise.all(
        Array.from({ length: 60 }, (_, i) => request(base, 'POST', '/api/auth/login', {
            body: { email: `synthetic${i}@example.com`, password: 'student-pass' },
        }))
    );
    assert.ok(logins.every(r => r.status === 200 && r.json.token));
    assert.equal(new Set(logins.map(r => r.json.user._id)).size, 60);

    const wrong = await Promise.all(
        Array.from({ length: 30 }, (_, i) => request(base, 'POST', '/api/auth/login', {
            body: { email: `synthetic${i}@example.com`, password: 'wrong-pass' },
        }))
    );
    assert.ok(wrong.every(r => r.status === 401 && !r.json.token));
});

test('dashboard aggregates over synthetic data', async () => {
    const res = await request(base, 'GET', '/api/dashboard/summary', { token: adminToken });
    assert.equal(res.json.totalStudents, TOTAL);
    assert.equal(res.json.totalDepartments, 3);
    const expectedSalary = Array.from({ length: TOTAL }, (_, i) => 500 + i).reduce((a, b) => a + b, 0);
    assert.equal(res.json.totalSalary, expectedSalary);
});
