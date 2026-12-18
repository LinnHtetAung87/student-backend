/**
 * In-memory fake of the Mongoose model layer for tests.
 *
 * Controllers/routes/middleware run for real over HTTP; only the model
 * statics + document save/deleteOne are replaced with an in-memory store.
 * Supports the query surface the backend uses: find/findOne/findById with
 * populate/select/sort/skip/limit chaining, findByIdAndUpdate ($set/$unset,
 * new, runValidators), countDocuments, distinct, deleteMany, and the two
 * dashboard aggregate shapes. Document validation and pre('deleteOne')
 * hooks still run through real Mongoose.
 */
import mongoose from 'mongoose';
import User from '../../models/User.js';
import Department from '../../models/Department.js';
import Student from '../../models/Student.js';
import Leave from '../../models/Leave.js';
import Salary from '../../models/Salary.js';

export const MODELS = { User, Department, Student, Leave, Salary };

const stores = new Map(Object.keys(MODELS).map(name => [name, []]));

// path -> model name, per model, for populate emulation
const REFS = {
    Student: { userId: 'User', department: 'Department' },
    Leave: { studentId: 'Student' },
    Salary: { studentId: 'Student' },
    User: {},
    Department: {},
};

const eq = (a, b) => {
    if (a === b) return true;
    if (a === null || a === undefined || b === null || b === undefined) return false;
    if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
    return String(a) === String(b);
};

const matches = (doc, filter = {}) => {
    for (const [key, condition] of Object.entries(filter)) {
        if (key === '$or') {
            if (!condition.some(sub => matches(doc, sub))) return false;
            continue;
        }
        if (key === '$and') {
            if (!condition.every(sub => matches(doc, sub))) return false;
            continue;
        }
        const value = doc[key];
        if (condition && typeof condition === 'object' && !(condition instanceof Date)
            && !(condition instanceof mongoose.Types.ObjectId) && !Array.isArray(condition)) {
            if ('$in' in condition) {
                if (!condition.$in.some(v => eq(value, v))) return false;
                continue;
            }
            if ('$ne' in condition) {
                if (eq(value, condition.$ne)) return false;
                continue;
            }
            if ('$regex' in condition) {
                const re = new RegExp(condition.$regex, condition.$options || '');
                if (!re.test(String(value ?? ''))) return false;
                continue;
            }
            if ('$exists' in condition) {
                if ((value !== undefined) !== condition.$exists) return false;
                continue;
            }
        }
        if (!eq(value, condition)) return false;
    }
    return true;
};

const applySelect = (obj, select) => {
    if (!select) return obj;
    if (typeof select === 'string') {
        const parts = select.split(/\s+/).filter(Boolean);
        if (parts.some(p => p.startsWith('-'))) {
            const out = { ...obj };
            for (const p of parts) if (p.startsWith('-')) delete out[p.slice(1)];
            return out;
        }
        const out = { _id: obj._id };
        for (const p of parts) if (p in obj) out[p] = obj[p];
        return out;
    }
    // object form, e.g. { password: 0 }
    const out = { ...obj };
    for (const [k, v] of Object.entries(select)) {
        if (v === 0 || v === false) delete out[k];
    }
    return out;
};

const plain = (doc) => (doc && typeof doc.toObject === 'function' ? doc.toObject() : { ...doc });

class FakeQuery {
    constructor(modelName, producer) {
        this.modelName = modelName;
        this.producer = producer; // () => doc | doc[] | null (stored mongoose docs)
        this.populates = [];
        this.selectSpec = null;
        this.sortSpec = null;
        this.skipN = 0;
        this.limitN = null;
    }
    populate(pathOrObj, select) {
        if (typeof pathOrObj === 'string') {
            this.populates.push({ path: pathOrObj, select });
        } else {
            this.populates.push(pathOrObj);
        }
        return this;
    }
    select(spec) { this.selectSpec = spec; return this; }
    sort(spec) { this.sortSpec = spec; return this; }
    skip(n) { this.skipN = n; return this; }
    limit(n) { this.limitN = n; return this; }
    lean() { return this; }

    resolveDoc(doc) {
        if (!doc) return null;
        let obj = plain(doc);
        for (const pop of this.populates) {
            obj = populatePath(this.modelName, obj, pop);
        }
        obj = applySelect(obj, this.selectSpec);
        return attachDocMethods(this.modelName, doc, obj);
    }

    async exec() {
        let result = this.producer();
        if (Array.isArray(result)) {
            let docs = [...result];
            if (this.sortSpec) {
                const entries = Object.entries(this.sortSpec);
                docs.sort((a, b) => {
                    for (const [field, dir] of entries) {
                        const av = a[field]; const bv = b[field];
                        if (av < bv) return -1 * dir;
                        if (av > bv) return 1 * dir;
                    }
                    return 0;
                });
            }
            if (this.skipN) docs = docs.slice(this.skipN);
            if (this.limitN !== null) docs = docs.slice(0, this.limitN);
            return docs.map(d => this.resolveDoc(d));
        }
        return this.resolveDoc(result);
    }
    then(onFulfilled, onRejected) {
        return this.exec().then(onFulfilled, onRejected);
    }
    catch(onRejected) { return this.exec().catch(onRejected); }
}

const populatePath = (modelName, obj, pop) => {
    const refName = REFS[modelName]?.[pop.path];
    if (!refName) return obj;
    const refId = obj[pop.path]?._id ?? obj[pop.path];
    const refDoc = stores.get(refName).find(d => eq(d._id, refId));
    if (!refDoc) return { ...obj, [pop.path]: null };
    let refObj = plain(refDoc);
    const nested = pop.populate ? (Array.isArray(pop.populate) ? pop.populate : [pop.populate]) : [];
    for (const nestedPop of nested) {
        refObj = populatePath(refName, refObj, nestedPop);
    }
    refObj = applySelect(refObj, pop.select);
    return { ...obj, [pop.path]: refObj };
};

const runDeleteHooks = async (modelName, doc) => {
    const hooks = MODELS[modelName].schema.s.hooks;
    await new Promise((resolve, reject) => {
        hooks.execPre('deleteOne', doc, [doc], (err) => (err ? reject(err) : resolve()));
    });
};

const attachDocMethods = (modelName, storedDoc, obj) => {
    // Non-enumerable so JSON.stringify / assert.deepEqual see plain data,
    // while controllers can still call save()/deleteOne() on results.
    Object.defineProperties(obj, {
        save: {
            enumerable: false,
            value: async () => {
                for (const [k, v] of Object.entries(obj)) {
                    if (k === '_id' || k === '__v') continue;
                    storedDoc.$set(k, v);
                }
                await storedDoc.validate();
                if (!stores.get(modelName).includes(storedDoc)) {
                    stores.get(modelName).push(storedDoc);
                }
                return obj;
            },
        },
        deleteOne: {
            enumerable: false,
            value: async () => {
                await runDeleteHooks(modelName, storedDoc);
                const store = stores.get(modelName);
                const idx = store.indexOf(storedDoc);
                if (idx >= 0) store.splice(idx, 1);
                return { deletedCount: 1 };
            },
        },
    });
    return obj;
};

const idOf = (idOrObj) => (idOrObj && typeof idOrObj === 'object' && '_id' in idOrObj ? idOrObj._id : idOrObj);

const applyUpdate = (doc, update) => {
    const snapshot = plain(doc);
    const setFields = update.$set ? { ...update } : { $set: update };
    for (const [k, v] of Object.entries(setFields.$set || {})) {
        if (v !== undefined) doc.$set(k, v);
    }
    for (const k of Object.keys(update.$unset || {})) {
        doc.$set(k, undefined);
    }
    return snapshot;
};

const patchModel = (modelName) => {
    const Model = MODELS[modelName];
    const store = () => stores.get(modelName);

    Model.find = (filter = {}) => new FakeQuery(modelName, () => store().filter(d => matches(plain(d), filter)));
    Model.findOne = (filter = {}) => new FakeQuery(modelName, () => store().find(d => matches(plain(d), filter)) || null);
    Model.findById = (id) => new FakeQuery(modelName, () => store().find(d => eq(d._id, idOf(id))) || null);
    Model.countDocuments = async (filter = {}) => store().filter(d => matches(plain(d), filter)).length;
    Model.distinct = async (field) => [...new Set(store().map(d => String(d[field])))];
    Model.deleteMany = async (filter = {}) => {
        const before = store().length;
        stores.set(modelName, store().filter(d => !matches(plain(d), filter)));
        return { deletedCount: before - stores.get(modelName).length };
    };
    Model.findByIdAndUpdate = (id, update, options = {}) => new FakeQuery(modelName, () => {
        const doc = store().find(d => eq(d._id, idOf(id)));
        if (!doc) return null;
        const snapshot = applyUpdate(doc, update);
        // Validation is checked by the caller awaiting the query; emulate
        // runValidators by validating synchronously-ish via validateSync.
        if (options.runValidators) {
            const err = doc.validateSync();
            if (err) {
                // roll back
                for (const [k, v] of Object.entries(snapshot)) doc.$set(k, v);
                throw err;
            }
        }
        if (options.new) return doc;
        const old = new Model();
        old.$init(snapshot, () => {});
        return old;
    });
    Model.aggregate = async (pipeline) => {
        const group = pipeline.find(stage => stage.$group)?.$group;
        if (!group) return [];
        if (group._id === null && group.totalSalary) {
            const totalSalary = store().reduce((sum, d) => sum + (Number(d.salary) || 0), 0);
            return store().length ? [{ _id: null, totalSalary }] : [];
        }
        if (group._id === '$status') {
            const counts = new Map();
            for (const d of store()) counts.set(d.status, (counts.get(d.status) || 0) + 1);
            return [...counts.entries()].map(([_id, count]) => ({ _id, count }));
        }
        throw new Error(`fakeDb: unsupported aggregate ${JSON.stringify(pipeline)}`);
    };

    Model.prototype.save = async function save() {
        await this.validate();
        // Emulate the unique indexes declared in the schemas.
        for (const [fields] of Model.schema.indexes()) {
            const uniqueFields = Object.keys(fields);
            const isUnique = Model.schema.indexes().some(([f, opts]) => opts.unique && Object.keys(f).join() === uniqueFields.join());
            if (!isUnique) continue;
            const clash = store().some(d => d !== this && uniqueFields.every(f => eq(d[f], this[f])));
            if (clash) {
                const err = new Error('E11000 duplicate key error');
                err.code = 11000;
                err.keyPattern = Object.fromEntries(uniqueFields.map(f => [f, 1]));
                throw err;
            }
        }
        if (!store().includes(this)) store().push(this);
        return this;
    };
    Model.prototype.deleteOne = async function deleteOne() {
        await runDeleteHooks(modelName, this);
        const idx = store().indexOf(this);
        if (idx >= 0) store().splice(idx, 1);
        return { deletedCount: 1 };
    };
};

let installed = false;
export const installFakeDb = () => {
    if (installed) return;
    installed = true;
    mongoose.set('bufferCommands', false);
    for (const name of Object.keys(MODELS)) patchModel(name);
};

export const resetFakeDb = () => {
    for (const name of stores.keys()) stores.set(name, []);
};

export const storeOf = (modelName) => stores.get(modelName);

/** Insert a raw document bypassing setters (e.g. legacy mixed-case email). */
export const insertRaw = async (modelName, fields) => {
    const Model = MODELS[modelName];
    const doc = new Model();
    await new Promise((resolve, reject) => {
        doc.$init({ _id: new mongoose.Types.ObjectId(), ...fields }, (err) => (err ? reject(err) : resolve()));
    });
    stores.get(modelName).push(doc);
    return doc;
};
