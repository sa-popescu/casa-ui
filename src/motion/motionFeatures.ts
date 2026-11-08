import { domAnimation } from 'framer-motion';

/**
 * The animation features Casa UI uses: enter and exit animations, hover, tap
 * and focus. Loaded on its own after the first render (see MotionProvider), so
 * none of it is in the code every page waits for. Layout animations and drag
 * (domMax) are not included; a component that needs them would have to load
 * them here first.
 */
export default domAnimation;
