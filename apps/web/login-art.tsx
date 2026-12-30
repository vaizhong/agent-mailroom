// Folded paper and its trail are decorative. No animation loop or WebGL is needed to sign in.
export function LoginArt() {
  return (
    <svg className="login-flight" viewBox="0 0 800 640" aria-hidden="true">
      <defs>
        <linearGradient id="wing" x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0.05" stopColor="#ffb644" />
          <stop offset="0.55" stopColor="#ff8329" />
          <stop offset="1" stopColor="#ff4c0f" />
        </linearGradient>
        <linearGradient id="fold" x1="0" y1="0.85" x2="0.8" y2="0">
          <stop stopColor="#a93206" />
          <stop offset="1" stopColor="#f2580c" />
        </linearGradient>
        <linearGradient id="tip" x1="0" y1="0" x2="0.35" y2="1">
          <stop stopColor="#ffb854" />
          <stop offset="0.62" stopColor="#ff6a17" />
          <stop offset="1" stopColor="#f43805" />
        </linearGradient>
      </defs>
      <path
        className="login-trail"
        d="M-30 578C100 608 250 452 194 414C145 380 111 569 363 351"
      />
      <g className="login-plane">
        <path fill="url(#wing)" d="M126 269 663 143 379 336Z" />
        <path fill="url(#fold)" d="M379 336 663 143 363 439Z" />
        <path fill="#f3671a" d="M363 439 403 344 468 402Z" />
        <path fill="url(#tip)" d="M403 344 663 143 532 488Z" />
        <path
          stroke="#ffd898"
          strokeWidth="1.8"
          fill="none"
          d="M126 269 663 143 403 344M379 336 663 143"
        />
        <path
          fill="#fff"
          fillOpacity=".9"
          d="m484 409 43-12-24 20zm22 10 21-22-9 34z"
        />
      </g>
    </svg>
  );
}
