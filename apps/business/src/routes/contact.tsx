import { Title } from '@solidjs/meta';
import StandardHeader from '~/components/sections/shared/standard-header';

export default function Contact() {
    return (
        <main>
            <Title>Contact - Sedaia Designs</Title>
            <StandardHeader
                title={'Contact me'}
                image={'/images/headers/commissions.avif'}
            />
        </main>
    );
}
