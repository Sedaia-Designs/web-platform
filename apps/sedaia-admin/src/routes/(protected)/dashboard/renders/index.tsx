import { Title } from '@solidjs/meta';
import { RenderImage } from '~/types';

export default function RenderHome() {
    return (
        <main>
            <Title>Render Management</Title>

            <article>
                <div class={'render-list'}>
                    <RenderListItem />
                </div>
            </article>
        </main>
    );
}

function RenderListItem(render: RenderImage) {
    function updateRender() {
        window.alert('Submitting request');
    }
    return (
        <div class={'render-item'} data-expanded={false}>
            <div class={'line-display'}>
                <img
                    src={`${render.basePath}/thumbnail.webp`}
                    alt={render.description}
                />
                <span>Frozen Phoenix</span>
            </div>
            <div class={'expanded-item'}>
                <form onSubmit={updateRender()}>
                    <input type={'text'} value={''} />

                    <input type={'submit'} value={'Submit'} />
                </form>
            </div>
        </div>
    );
}
