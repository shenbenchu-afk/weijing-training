// Same boundary as the mobile stylesheet. Desktop starts at its original 900px minimum.
export const phone = globalThis.matchMedia?.('(max-width: 899.98px), (pointer: coarse) and (max-width: 1024px) and (max-height: 540px)') ?? { matches: false };
