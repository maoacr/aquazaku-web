import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      /*
       * «Registrar pago» y «Adjuntar comprobante» mandan el archivo crudo en el
       * multipart del Server Action (S4, D5): hasta 5 MB más los campos y los
       * bordes del multipart. El base64 —un tercio más— se arma en el servidor,
       * hacia `api/`, y no cuenta acá. El default es 1 MB.
       */
      bodySizeLimit: '6mb',
    },
  },
}

export default nextConfig
