// Decorative data helper drawn with the portal theme colours; motion lives in talkToData.css.
export default function TalkAvatar({ size = 32, thinking = false, still = false }) {
  return (
    <svg className={`talk-avatar${thinking ? ' talk-avatar--thinking' : ''}${still ? ' talk-avatar--still' : ''}`}
      width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle className="talk-avatar__disc" cx="24" cy="24" r="24" />
      <g className="talk-avatar__figure">
        <path className="talk-avatar__shell" d="M13 44.2C15.500 39.500 19.500 37 24 37s8.500 2.500 11 7.200C31.800 46.600 28 48 24 48s-7.800-1.400-11-3.800Z" />
        <path className="talk-avatar__stem" d="M24 13V9" />
        <circle className="talk-avatar__signal" cx="24" cy="7.500" r="2.800" />
        <rect className="talk-avatar__shell" x="6.500" y="20" width="5" height="10" rx="2.500" />
        <rect className="talk-avatar__shell" x="36.500" y="20" width="5" height="10" rx="2.500" />
        <rect className="talk-avatar__shell" x="9" y="12" width="30" height="27" rx="11" />
        <rect className="talk-avatar__face" x="12.500" y="16" width="23" height="16" rx="7" />
        <g className="talk-avatar__eyes">
          <circle cx="19" cy="22.500" r="2.200" />
          <circle cx="29" cy="22.500" r="2.200" />
        </g>
        <path className="talk-avatar__smile" d="M20.500 26.500q3.500 3 7 0" />
        <circle className="talk-avatar__hum" cx="24" cy="27.500" r="1.600" />
        <g className="talk-avatar__bars">
          <rect x="19.500" y="34.500" width="2" height="2.500" rx="1" />
          <rect x="23" y="33.500" width="2" height="3.500" rx="1" />
          <rect x="26.500" y="34" width="2" height="3" rx="1" />
        </g>
      </g>
    </svg>
  );
}
