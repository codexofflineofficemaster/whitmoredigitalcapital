import { setting } from './db.js';

// Route permissions still apply. Only a reviewer can sign their own work.
export const separateReviewer = () => setting('review_two_person') !== '0';
export const needsOther = (author, admin) => author === admin.id && (separateReviewer() || !admin.can?.('rules'));
