/// <reference types="astro/client" />

declare global {
    interface Window {
        __gsapCleanups: (() => void)[];
    }
}

export { };
