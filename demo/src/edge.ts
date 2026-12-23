// The edge-to-edge look, off by default in the kit: the Media page's switch turns it on for the viewer,
// the editor and the phone's bottom bar.
import { ref } from 'vue';

export const edge = ref(new URLSearchParams(location.search).has('edge'));
