import './style.css'

// base da API de geocoding da Open-Meteo
const urlGeocoding = "https://geocoding-api.open-meteo.com/"

// converte "YYYY-MM-DD" em "Hoje", "Amanhã" ou "dia da semana, dd/mm"
function formatarData(isoString:string): string {
    // ISO sem timezone vira UTC no new Date(), transformando data errada no BR
    // para corrigir, força horário local parseando ano/mês/dia manualmente
    const [ano, mes, dia] = isoString.split('-')
    const data = new Date(Number(ano), Number(mes) - 1, Number(dia))
    const hoje = new Date()

    // zera horas para comparar só data (evita erro de fuso horário)
    data.setHours(0, 0, 0, 0)
    hoje.setHours(0, 0, 0, 0)

    const diffDias = Math.round((data.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24))

    if (diffDias === 0)
        return 'Hoje'
    else if (diffDias === 1)
        return 'Amanhã'
    else
        return data.toLocaleDateString('pt-BR', {
            weekday: 'short',
            day: '2-digit',
            month: '2-digit'
    })
}

function obterEmojiClima(weatherCode: number): string {
    // mapeamento baseado na doc Open-Meteo
    const emojiClima: Record<number, string> = {
        0: '☀️',
        1: '🌤️',
        2: '⛅',
        3: '☁️',
        45: '🌫️',
        48: '🌫️',
        51: '🌦️',
        53: '🌦️',
        55: '🌧️',
        56: '🌧️',
        57: '🌧️',
        61: '🌧️',
        63: '🌧️',
        65: '🌧️',
        66: '🌧️',
        67: '🌧️',
        71: '🌨️',
        73: '🌨️',
        75: '🌨️',
        77: '🌨️',
        80: '🌦️',
        81: '🌧️',
        82: '🌧️',
        85: '🌨️',
        86: '🌨️',
        95: '⛈️',
        96: '⛈️',
        99: '⛈️',
    }

    // código não mapeado
    return emojiClima[weatherCode] ?? '(?)'
}

interface Cidade {
    nome: string
    latitude: number
    longitude: number
    estado: string // admin1
    pais: string
}

async function buscarCidade(termo: string): Promise<Cidade[]> {
    if (!termo.trim())
        return []

    const url = `${urlGeocoding}v1/search?name=${encodeURIComponent(termo)}&count=10&language=pt&format=json`

    try {
        const resposta = await fetch(url)

        if (!resposta.ok) {
            throw new Error(`Erro HTTP:${resposta.status}`)
        }

        const dados = await resposta.json()

        // "c: any" porque a resposta da API não tem tipagem
        // API omite "results" quando não há resultados ("?? []")
        return (dados.results ?? []).map((c: any) => ({
            nome: c.name,
            latitude: c.latitude,
            longitude: c.longitude,
            estado: c.admin1,
            pais: c.country
        }))
    } catch(erro) {
        // falha silenciosa intencional para a busca aparecer sem resultados
        console.error(erro)
        return []
    }
}

let ultimaRequisicao = 0

async function obterPrevisao(latitude: number, longitude: number, nomeCidade?: string) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto`

    const container = document.getElementById('previsao')!
    const containerAtual = document.getElementById('atual')!
    const titulo = document.getElementById('titulo-previsao')!

    const idRequisicao = ++ultimaRequisicao

    // loading state
    container.innerHTML = ''
    containerAtual.textContent = 'Carregando...'
    titulo.textContent = nomeCidade ? `Previsão - ${nomeCidade}` : 'Previsão'

    try {
        // realiza requisição à API
        const resposta = await fetch(url)

        // API não lança erro em 4xx, precisa checar ok
        if (!resposta.ok) {
            throw new Error(`Erro HTTP:${resposta.status}`)
        }

        // converte a resposta para JSON
        const dados = await resposta.json()

        // ignora resposta de requisição antiga
        if (idRequisicao !== ultimaRequisicao)
            return

        const tempAtual = dados.current.temperature_2m
        const codeAtual = dados.current.weather_code
        const emojiAtual = obterEmojiClima(codeAtual)

        containerAtual.textContent = `${emojiAtual} Agora: ${tempAtual}°C`

        container.innerHTML = ''

        for (let i = 0; i < 3; i++) {
            const data = dados.daily.time[i]
            const dataFormatada = formatarData(data)
            const tempMax = dados.daily.temperature_2m_max[i]
            const tempMin = dados.daily.temperature_2m_min[i]
            const chuva = dados.daily.precipitation_probability_max[i]
            const emoji = obterEmojiClima(dados.daily.weather_code[i])

            const card = document.createElement('div')
            card.className = 'card-dia'
            card.textContent = `${emoji} ${dataFormatada}: Max ${tempMax}°C / Min ${tempMin}°C | Chuva: ${chuva}%`

            container.appendChild(card)
        }
    } catch (erro) {
        // ignora erro de requisição antiga
        if (idRequisicao !== ultimaRequisicao)
            return

        console.error(erro)
        titulo.textContent = 'Previsão'
        container.innerHTML = '<div class="erro">Erro ao carregar clima</div>'
        containerAtual.textContent = ''
    }
}

const inputBusca = document.getElementById('busca-cidade') as HTMLInputElement
const datalist = document.getElementById('sugestoes-cidades') as HTMLDataListElement

// adia a execução até o usuário parar de digitar por "espera" ms
function debounce<T extends (...args: any[]) => void>(fn: T, espera: number) {
    let timer: number | undefined

    return (...args: Parameters<T>) => {
        clearTimeout(timer)
        timer = window.setTimeout(() => fn(...args), espera)
    }
}

let ultimaBusca = 0

// busca cidades e preenche o datalist
async function atualizarSugestoes() {
    const termo = inputBusca.value.trim()

    // evita buscas com 1 letra só
    if (termo.length < 2) {
        ultimaBusca++
        datalist.innerHTML = ''
        inputBusca.classList.remove('carregando')
        return
    }

    // loading state
    const idBusca = ++ultimaBusca
    inputBusca.classList.add('carregando')

    try {
        const cidades = await buscarCidade(termo)

        // ignora resposta de busca antiga
        if (idBusca !== ultimaBusca)
            return

        datalist.innerHTML = ''

        cidades.forEach(cidade => {
            const option = document.createElement('option')
            option.value = [cidade.nome, cidade.estado].filter(Boolean).join(', ')
            option.dataset.lat = String(cidade.latitude)
            option.dataset.lon = String(cidade.longitude)

            datalist.appendChild(option)
        })
    } finally {
        if (idBusca === ultimaBusca)
            inputBusca.classList.remove('carregando')
    }
}

const atualizarSugestoesComDebounce = debounce(atualizarSugestoes, 350)

inputBusca.addEventListener('input', () => {
    const valor = inputBusca.value

    const option = Array.from(datalist.options).find(o => o.value === valor)

    if (option?.dataset.lat && option?.dataset.lon) {
        // usuário escolheu uma sugestão: carrega a previsão
        obterPrevisao(Number(option.dataset.lat), Number(option.dataset.lon), option.value)
        return
    }

    // usuário está digitando: busca sugestões
    atualizarSugestoesComDebounce()
})

// fallback inicial
obterPrevisao(-23.50167, -47.45806, 'Sorocaba, São Paulo')