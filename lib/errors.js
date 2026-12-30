// Thrown when a required server-side environment variable is missing or invalid.
export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}
