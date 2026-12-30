import { paths } from '~/router';

/**
 * The link to the privacy notice on the login and invite pages. It opens a new tab, as
 * leaving `/invite` would lose the invite's token.
 */
export default function PrivacyLink() {
    return (
        <p class={'privacy-link'}>
            <a class={'link'} href={String(paths.privacy())} target={'_blank'}>
                Privacy notice
            </a>
        </p>
    );
}
