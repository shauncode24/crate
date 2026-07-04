/**
 * Utility to gracefully format backend and external API errors.
 * Intercepts raw tracebacks, JSON strings, and API error payloads
 * to output user-friendly, descriptive messages.
 */
export function formatErrorMessage(error) {
  if (!error) return 'An unexpected error occurred.';
  
  // Get raw string representation
  let msg = typeof error === 'string' ? error : (error.message || String(error));
  msg = msg.trim();

  // 1. Check if the error is a raw JSON string containing a nested error payload (e.g., from Gemini or backend)
  if (msg.includes('{') && msg.includes('}')) {
    try {
      const startIdx = msg.indexOf('{');
      const endIdx = msg.lastIndexOf('}') + 1;
      if (startIdx !== -1 && endIdx !== -1) {
        const jsonStr = msg.substring(startIdx, endIdx);
        const parsed = JSON.parse(jsonStr);
        if (parsed.error?.message) {
          msg = parsed.error.message;
        } else if (parsed.message) {
          msg = parsed.message;
        } else if (parsed.detail) {
          msg = parsed.detail;
        }
      }
    } catch (_) {
      // Fallback to original string if JSON parsing fails
    }
  }

  const msgLower = msg.toLowerCase();

  // 2. Identify Gemini / Spotify quota & rate limit issues
  if (
    msgLower.includes('quota') || 
    msgLower.includes('rate-limit') || 
    msgLower.includes('rate limit') || 
    msgLower.includes('resource_exhausted') ||
    msg.includes('429') ||
    msgLower.includes('generativelanguage')
  ) {
    if (msgLower.includes('generativelanguage') || msgLower.includes('gemini') || msgLower.includes('quota')) {
      return 'Gemini AI rate limit exceeded (API 429). The application is currently under high load. Please wait a moment and try again.';
    }
    if (msgLower.includes('spotify')) {
      return 'Spotify API rate limit reached. Crate is backing off automatically. Please wait a moment.';
    }
    return 'Rate limit exceeded (API 429). Please wait a moment and try again.';
  }

  // 3. Network or connection failure
  if (msg === 'Failed to fetch' || msgLower.includes('networkerror') || msgLower.includes('cors')) {
    return 'Connection failed. Please check your internet connection or verify if the backend server is running.';
  }

  // 4. Bad Gateway, Timeout, or Internal Server errors
  if (msg.includes('502') || msgLower.includes('bad gateway')) {
    return 'Bad Gateway (502). The server is currently unresponsive. Please try again shortly.';
  }
  if (msg.includes('500') || msgLower.includes('internal server error')) {
    return 'Internal Server Error (500). Something went wrong on the server. Please try again with a smaller track list.';
  }
  if (msg.includes('504') || msgLower.includes('gateway timeout')) {
    return 'Gateway Timeout (504). The server took too long to respond. Please try again with fewer tracks.';
  }
  if (msg.includes('403') || msgLower.includes('forbidden')) {
    return 'Access Forbidden (403). Your session might have expired or you lack permissions for this action.';
  }

  // Return cleaned up message (max length constraint for neat display)
  if (msg.length > 200) {
    return msg.slice(0, 197) + '...';
  }
  
  return msg;
}
