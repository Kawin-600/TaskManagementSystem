export function LoginPlanner() {
  return (
    <svg aria-hidden="true" className="login-planner" viewBox="0 0 440 190" fill="none">
      <defs>
        <linearGradient id="login-cover" x1="0" y1="0" x2=".8" y2="1">
          <stop stopColor="#8684ff"/>
          <stop offset="1" stopColor="#4941ce"/>
        </linearGradient>
        <linearGradient id="login-paper" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="white"/>
          <stop offset="1" stopColor="#f3f6ff"/>
        </linearGradient>
        <pattern id="login-dots" width="15" height="15" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.3" fill="#9499ec"/>
        </pattern>
      </defs>
      <ellipse cx="236" cy="101" rx="146" ry="81" fill="#b9c6ff" opacity=".12"/>
      <path fill="url(#login-dots)" opacity=".6" d="M86 13h96v59H86zM297 102h90v62h-90z"/>
      <path className="planner-trail" d="M12 127c55 12 99-61 51-56-45 5 40 109 181 59 64-23 98-56 128-80" stroke="#9397ef" strokeWidth="2" strokeLinecap="round" strokeDasharray="4 7"/>
      <g className="planner-sheet" transform="translate(161 20) rotate(8 73 78)">
        <rect x="5" y="8" width="146" height="148" rx="16" fill="#6057cb" opacity=".2"/>
        <rect y="4" width="146" height="148" rx="16" fill="#3732a6"/>
        <rect width="146" height="148" rx="16" fill="url(#login-cover)"/>
        <rect x="9" y="9" width="128" height="129" rx="10" fill="url(#login-paper)"/>
        <rect x="44" y="-4" width="58" height="19" rx="7" fill="#343193"/>
        <rect x="44" y="-7" width="58" height="19" rx="7" fill="#ffbf54"/>
        <path d="M55 1h36" stroke="#ffeab3" strokeWidth="4" strokeLinecap="round"/>
        <g strokeLinecap="round" strokeWidth="6">
          <path d="M55 39h57M55 72h46M55 105h54" stroke="#6873c4"/>
          <path d="M55 50h39M55 83h60M55 116h33" stroke="#d2dafa"/>
        </g>
        <g fill="#28b89a">
          <rect x="24" y="35" width="18" height="18" rx="5"/>
          <rect x="24" y="68" width="18" height="18" rx="5"/>
        </g>
        <path d="m28 44 3 3 7-7m-10 37 3 3 7-7" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
        <rect x="25" y="102" width="16" height="16" rx="4" stroke="#a5b4fc" strokeWidth="2"/>
      </g>
      <g className="planner-calendar" transform="translate(81 80) rotate(-9 49 40)">
        <rect x="2" y="6" width="100" height="79" rx="12" fill="#524ba6" opacity=".24"/>
        <rect width="100" height="79" rx="12" fill="url(#login-paper)"/>
        <path d="M0 12A12 12 0 0 1 12 0h76a12 12 0 0 1 12 12v11H0Z" fill="#ff9777"/>
        <path d="M22-4V9M78-4V9" stroke="#434794" strokeWidth="7" strokeLinecap="round"/>
        <path d="M16 37h68M16 50h68M16 63h68" stroke="#cbd4f8" strokeWidth="7" strokeDasharray="9 10"/>
        <rect x="32" y="43" width="16" height="14" rx="4" fill="#6665f3"/>
      </g>
      <g className="planner-badge">
        <circle cx="305" cy="135" r="33" fill="#128b82"/>
        <circle cx="305" cy="131" r="33" fill="#35ceab"/>
        <path className="planner-tick" pathLength="1" d="m289 132 11 10 21-23" stroke="white" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round"/>
      </g>
      <g className="planner-plane">
        <path d="m338 34 72-20-36 57-5-24Z" fill="#706ff6"/>
        <path d="m369 47 41-33-31 39-5 18Z" fill="#3730a3"/>
        <path d="m379 53 31-39-10 51Z" fill="#a5b4fc"/>
      </g>
      <path className="planner-stars" d="m100 24 3 10 10 3-10 3-3 10-3-10-10-3 10-3Zm269 64 3 9 9 3-9 3-3 9-3-9-9-3 9-3Z" fill="#fbb445"/>
    </svg>
  );
}
