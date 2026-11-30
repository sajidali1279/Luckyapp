// A failed async route handler (a rejected promise) goes to Express's error handler instead of being lost. The same code as the
// express-async-errors package 3.1.1 (ISC licence, github.com/davidbanham/express-async-errors), kept here (2026-11-29) because that
// package has had no release since 2018 and every request passes through it. Imported once, first thing in index.ts, before any router
// is made. Express 5 does this by itself; drop this file when the backend moves to Express 5.
/* eslint-disable @typescript-eslint/no-var-requires */
const Layer = require('express/lib/router/layer');
const Router = require('express/lib/router');

type AnyFn = ((...args: any[]) => any) & Record<string, unknown>;

const last = <T>(arr: T[] = []): T | undefined => arr[arr.length - 1];
const noop = () => {};

function copyFnProps(oldFn: AnyFn, newFn: AnyFn): AnyFn {
  Object.keys(oldFn).forEach((key) => { newFn[key] = oldFn[key]; });
  return newFn;
}

function wrap(fn: AnyFn): AnyFn {
  const newFn = function newFn(this: unknown, ...args: any[]) {
    const ret = fn.apply(this, args);
    const next = (args.length === 5 ? args[2] : last(args)) || noop;
    if (ret && typeof ret.catch === 'function') ret.catch((err: unknown) => next(err));
    return ret;
  } as AnyFn;
  Object.defineProperty(newFn, 'length', { value: fn.length, writable: false });
  return copyFnProps(fn, newFn);
}

const originalParam = Router.prototype.constructor.param;
Router.prototype.constructor.param = function param(this: unknown, name: string, fn: AnyFn) {
  return originalParam.call(this, name, wrap(fn));
};

Object.defineProperty(Layer.prototype, 'handle', {
  enumerable: true,
  get() { return this.__handle; },
  set(fn: AnyFn) { this.__handle = wrap(fn); },
});

export {};
