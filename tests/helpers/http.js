process.env.JWT_KEY = process.env.JWT_KEY || 'test-jwt-secret';
process.env.NODE_ENV = process.env.NODE_ENV || 'test';

import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { createApp } from '../../app.js';
import { installFakeDb, resetFakeDb, MODELS } from './fakeDb.js';

installFakeDb();

export const startServer = async () => {
    const app = createApp();
    const server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    return { server, base };
};

let ipCounter = 0;
/** Each call uses a fresh client IP unless one is pinned (rate-limit tests). */
export const request = async (base, method, path, { body, token, headers = {}, ip } = {}) => {
    const res = await fetch(`${base}${path}`, {
        method,
        headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'X-Forwarded-For': ip || `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter += 1) % 250}`,
            ...headers,
        },
        body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* csv / plain text */ }
    return { status: res.status, headers: res.headers, json, text };
};

export const hash = (password) => bcrypt.hash(password, 4); // low cost for test speed

export const seedUser = async ({ name = 'Test User', email, password = 'secret1', role = 'student', ...rest } = {}) => {
    const user = new MODELS.User({
        name, email, password: await hash(password), role, ...rest,
    });
    await user.save();
    return user;
};

export const seedAdmin = (overrides = {}) =>
    seedUser({ name: 'Admin', email: 'admin@gmail.com', password: 'admin123', role: 'admin', ...overrides });

export const tokenFor = (user) =>
    jwt.sign({ _id: user._id, role: user.role }, process.env.JWT_KEY, { expiresIn: '7d', algorithm: 'HS256' });

export const seedDepartment = async (overrides = {}) => {
    const dep = new MODELS.Department({ dep_name: 'Computer Science', description: 'CS dept', ...overrides });
    await dep.save();
    return dep;
};

export const seedStudent = async ({ user, department, studentId = 'STU-001', salary = 1000, ...rest } = {}) => {
    const student = new MODELS.Student({
        userId: user._id, department: department._id, studentId, salary, ...rest,
    });
    await student.save();
    return student;
};

export { resetFakeDb, MODELS };
