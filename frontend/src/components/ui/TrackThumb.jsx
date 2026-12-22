/** Album cover, or a note symbol when Spotify has none. */
export default function TrackThumb({ url, className = '' }) {
  if (!url) return <div className={`review-thumb review-thumb--placeholder ${className}`} aria-hidden="true">♪</div>;
  return <img src={url} alt="" loading="lazy" className={`review-thumb ${className}`} />;
}
