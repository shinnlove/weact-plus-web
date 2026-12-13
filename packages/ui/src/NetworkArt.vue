<script setup lang="ts">
defineProps<{ warehouse: boolean }>()
</script>
<template>
  <svg class="network" viewBox="0 0 640 365" fill="none" aria-hidden="true">
    <defs>
      <pattern id="grid" width="64" height="32" patternUnits="userSpaceOnUse">
        <path d="M0 0 64 32M0 32 64 0" stroke="white" stroke-opacity=".11" stroke-width=".85" />
      </pattern>
      <linearGradient id="ice">
        <stop stop-color="#fff" />
        <stop offset="1" stop-color="#cfe6ff" />
      </linearGradient>
      <g id="shop">
        <path d="m0 110 105 53 98-49-105-53Z" fill="url(#ice)" />
        <path d="m0 110 105 53v8L0 118Z" fill="#abc7e2" />
        <path d="m105 163 98-49v8l-98 49Z" fill="#678db7" />
        <path d="m28 55 86 43v46l-86-43Z" fill="#e2f3ff" />
        <path d="m114 98 65-33v46l-65 33Z" fill="var(--shade)" />
        <path d="m35 63 25 12v42l-25-12Zm32 16 39 19v29l-39-19Z" fill="#7fa4be" />
        <path d="m19 47 74-37 94 47-74 37Z" fill="var(--roof)" />
        <path d="m19 47 94 47v9L19 56Z" fill="var(--accent)" />
        <path d="m113 94 74-37v9l-74 37Z" fill="var(--shade)" />
        <path d="m23 55 88 44-16 7-88-44Z" fill="white" />
        <path
          d="m23 55 88 44-16 7-88-44Z"
          fill="var(--roof)"
          stroke-dasharray="12 12"
          stroke="white"
          stroke-width="8"
          transform="translate(1 2)"
        />
        <path d="m7 62 88 44v7L7 69Z" fill="var(--accent)" />
        <path d="m95 106 16-7v7l-16 7Z" fill="var(--shade)" />
      </g>
      <g id="parcel">
        <path d="m0 0 21-10 21 10-21 10Z" fill="#ffdfa1" />
        <path d="m0 0 21 10v25L0 24Z" fill="#f5af57" />
        <path d="m21 10 21-10v24L21 35Z" fill="#cf7436" />
        <path d="m10-5 21 10v9" stroke="#fff0c4" stroke-width="4" />
      </g>
    </defs>
    <rect width="640" height="365" fill="url(#grid)" />
    <path d="M120 222 325 325 552 212" stroke="#c9eaff" stroke-width="2" stroke-dasharray="7 5" />
    <g fill="#f6faff" stroke="var(--roof)" stroke-width="3">
      <circle cx="325" cy="325" r="6" />
      <circle cx="420" cy="278" r="5" />
      <circle cx="242" cy="283" r="5" />
    </g>
    <g v-if="warehouse" transform="translate(24 0)">
      <path d="m15 193 204 101 181-90-203-101Z" fill="url(#ice)" />
      <path d="m15 193 204 101v9L15 202Z" fill="#a8c5ed" />
      <path d="m219 294 181-90v9l-181 90Z" fill="#7094cf" />
      <path d="m64 91 184 92v75L64 166Z" fill="#e2f3ff" />
      <path d="m248 183 124-62v75l-124 62Z" fill="#7a9fda" />
      <path d="m55 91 135-67 193 96-135 68Z" fill="var(--roof)" />
      <path d="m55 91 193 97v12L55 104Z" fill="var(--accent)" />
      <path d="m248 188 135-68v12l-135 68Z" fill="var(--shade)" />
      <g v-for="n of [0, 1, 2]" :key="n" :transform="'translate(' + n * 55 + ' ' + n * 27.5 + ')'">
        <path d="m77 128 43 21v45l-43-21Z" fill="#7296c5" />
        <path
          v-for="v in [6, 15, 24, 33]"
          :key="v"
          d="m77 128 43 21"
          :transform="'translate(0 ' + v + ')'"
          stroke="#d2e4f7"
          stroke-width="2"
        />
        <path d="m137 70 29-15 32 16-29 15Z" fill="#f1f7ff" />
        <path d="m137 70 32 16v6l-32-16Z" fill="#a6c3fa" />
      </g>
    </g>
    <use v-else href="#shop" transform="translate(18 -4) scale(1.76)" />
    <use href="#parcel" x="96" y="192" />
    <use href="#parcel" x="143" y="215" />
    <use href="#parcel" x="120" y="168" />
    <use href="#shop" x="414" y="86" />
    <use href="#parcel" transform="translate(475 210) scale(.63)" />
  </svg>
</template>
