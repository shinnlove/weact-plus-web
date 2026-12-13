<template>
  <svg class="scenery" viewBox="0 0 420 166" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="sky" x1="0" x2="1" y1="0" y2=".35">
        <stop stop-color="#123e37" />
        <stop offset=".42" stop-color="#1e5047" />
        <stop offset="1" stop-color="#6a8a73" />
      </linearGradient>
      <linearGradient id="veil">
        <stop stop-color="#123e37" />
        <stop offset=".32" stop-color="#123e37" stop-opacity=".92" />
        <stop offset=".72" stop-color="#123e37" stop-opacity="0" />
      </linearGradient>
      <pattern
        id="etch"
        width="4"
        height="5"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(24)"
      >
        <path d="M0 0V5" stroke="#fff6cb" stroke-width="1.3" />
      </pattern>
      <g id="pine" fill="currentColor">
        <path
          d="M0 0L-2 -12L-10 -10L-4 -23L-8 -21L-3 -33L-6 -32L0 -48L6 -32L3 -33L9 -20L4 -23L10 -11L2 -13L1 0Z"
        />
      </g>
    </defs>
    <path fill="url(#sky)" d="M0 0H420V166H0Z" />
    <circle cx="330" cy="65" r="28" fill="#f5c580" />
    <circle cx="330" cy="65" r="33" stroke="#f5c580" fill="none" stroke-width=".6" opacity=".65" />
    <g fill="none" stroke-linecap="round" stroke="#f7daa1">
      <path d="M224 45H265M231 48H276M357 57H429M392 61H430M284 80H354M299 83H368" opacity=".5" />
      <path
        d="M274 60q5 -2 9 2q3 -6 8 -6M259 66q4 -1 7 2q2 -4 5 -4M291 44q4 -2 6 1q2 -4 6 -4"
        stroke-width="1.5"
      />
    </g>
    <path
      fill="#a1ac85"
      d="M90 134L184 93L214 101L247 83L261 86L275 76L293 85L321 94L360 75L377 82L410 56L420 61V166H90Z"
    />
    <path
      fill="#688774"
      d="M30 163L219 83L239 88L266 108L285 105L313 114L362 86L388 98L420 89V166H30Z"
    />
    <path
      fill="url(#etch)"
      opacity=".24"
      d="M219 83L207 99L233 113L245 110L268 120L304 124L266 108L239 88Z M362 86L343 102L378 117L416 122L381 95Z"
    />
    <path
      fill="#d7cc99"
      opacity=".7"
      d="M204 111Q240 105 280 120Q319 125 354 107Q324 131 276 133L204 138Z"
    />
    <path fill="#386755" d="M40 137Q102 86 175 77L210 95L224 94Q279 111 299 138L368 149H40Z" />
    <path fill="#2a5649" d="M205 166Q329 129 362 114L379 114Q400 98 420 94V166Z" />
    <g color="#2a5649">
      <use href="#pine" transform="translate(363 126) scale(.45)" />
      <use href="#pine" transform="translate(373 125) scale(.62)" />
      <use href="#pine" transform="translate(388 123) scale(.54)" />
      <use href="#pine" transform="translate(399 116) scale(.69)" />
      <use href="#pine" transform="translate(414 114) scale(.52)" />
    </g>
    <path fill="#133f39" d="M0 81Q177 74 226 123Q274 145 364 148L420 134V166H0Z" />
    <g color="#133f39">
      <use href="#pine" transform="translate(230 140) scale(.67)" />
      <use href="#pine" transform="translate(246 140) scale(1.05)" />
      <use href="#pine" transform="translate(258 140) scale(.58)" />
      <use href="#pine" transform="translate(267 149) scale(.86)" />
      <use href="#pine" transform="translate(275 145) scale(.39)" />
      <use href="#pine" transform="translate(397 151) scale(1.09)" />
      <use href="#pine" transform="translate(380 158) scale(.79)" />
      <use href="#pine" transform="translate(419 148) scale(1.32)" />
    </g>
    <path fill="url(#veil)" d="M0 0H420V166H0Z" />
  </svg>
</template>
