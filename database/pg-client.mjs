import pg from 'pg';

export async function connectDatabase(connectionString) {
    const client = new pg.Client({ connectionString });
    await client.connect();
    const query = async (statement, params = []) =>
        (await client.query(statement, params)).rows;
    return {
        query,
        transaction: async (work) => {
            await client.query('BEGIN');
            try {
                const result = await work({ query });
                await client.query('COMMIT');
                return result;
            } catch (error) {
                await client.query('ROLLBACK');
                throw error;
            }
        },
        close: () => client.end(),
    };
}
