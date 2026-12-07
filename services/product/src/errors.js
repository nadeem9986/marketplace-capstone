'use strict';
// Every error leaves the service in the same shape: { error: { code, message } }
class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const bad = (code, message) => new HttpError(400, code, message);
const unauthorized = (message = 'Login required') => new HttpError(401, 'UNAUTHORIZED', message);
const forbidden = (code, message) => new HttpError(403, code, message);
const notFound = (message = 'Not found') => new HttpError(404, 'NOT_FOUND', message);
const conflict = (code, message) => new HttpError(409, code, message);

module.exports = { HttpError, bad, unauthorized, forbidden, notFound, conflict };
