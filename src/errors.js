// An error the phone should see: an HTTP status and a message to show. An error
// thrown without a status reaches the phone as a plain "server error" (see app.js).
class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

module.exports = { HttpError };
