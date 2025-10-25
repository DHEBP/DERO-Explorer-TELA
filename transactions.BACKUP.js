({
name: 'transactions',
version: '2.0.0',

async renderTransaction(txHash, xswdCall) {
    try {
        // Try to use enhanced transaction renderer if available
        try {
            const coreModule = await window.lm('transactions-core');
            if (coreModule && coreModule.renderEnhancedTransaction) {
                console.log('Using modular transaction renderer');
                return await coreModule.renderEnhancedTransaction(txHash, xswdCall);
            }
        } catch (e) {
            console.log('Enhanced renderer not available, using standard renderer');
        }
        
        console.log('Loading transaction details for:', txHash);
        
        // Try with decode_as_json first
        let txResponse = await xswdCall('DERO.GetTransaction', { txs_hashes: [txHash], decode_as_json: 1 });
        console.log('Transaction response (with decode):', txResponse);
        
        // If no response or empty, try without decode_as_json for TestNet compatibility
        if (!txResponse || !txResponse.txs || txResponse.txs.length === 0) {
            console.log('Trying without decode_as_json parameter...');
            txResponse = await xswdCall('DERO.GetTransaction', { txs_hashes: [txHash] });
            console.log('Transaction response (without decode):', txResponse);
        }
        
        // Check various response formats
        if (!txResponse || 
            (!txResponse.txs || txResponse.txs.length === 0) &&
            (!txResponse.txs_as_hex || txResponse.txs_as_hex.length === 0)) {
            console.log('Transaction not found in any response format');
            return this.renderTransactionNotFound(txHash);
        }

        const tx = txResponse.txs[0];
        let txData = {};
        
        // Try to parse JSON data if available
        if (tx.as_json && tx.as_json.length > 0) {
            try {
                txData = JSON.parse(tx.as_json);
                console.log('Parsed transaction JSON data:', txData);
            } catch (error) {
                console.log('Failed to parse as_json:', error);
                txData = {};
            }
        } else {
            console.log('No as_json data available, using transaction object fields');
            // Use transaction object fields directly
            txData = {
                version: tx.version || 1,
                unlock_time: tx.unlock_time || 0,
                vin: [], // Will be empty for coinbase
                vout: [], // Will be empty for Ring CT
                extra: tx.extra || []
            };
        }
        
        const txHex = txResponse.txs_as_hex ? txResponse.txs_as_hex[0] : '';
        
        console.log('Transaction object:', tx);
        console.log('Final transaction data:', txData);
        console.log('Transaction hex length:', txHex.length);
        console.log('Available timestamp fields:', {
            block_timestamp: tx.block_timestamp,
            timestamp: tx.timestamp,
            block_height: tx.block_height,
            txData_timestamp: txData.timestamp
        });
        
        // Improved timestamp extraction with multiple fallbacks
        let timestamp;
        let timestampSource = 'unknown';
        
        if (tx.block_timestamp) {
            // Handle timestamp format - check if it's already in milliseconds
            if (tx.block_timestamp > 1000000000000) {
                timestamp = new Date(tx.block_timestamp);
            } else {
                timestamp = new Date(tx.block_timestamp * 1000);
            }
            timestampSource = 'block_timestamp';
            console.log('Using block_timestamp:', tx.block_timestamp, 'converted to:', timestamp);
        } else if (tx.timestamp) {
            // Handle timestamp format - check if it's already in milliseconds
            if (tx.timestamp > 1000000000000) {
                timestamp = new Date(tx.timestamp);
            } else {
                timestamp = new Date(tx.timestamp * 1000);
            }
            timestampSource = 'tx.timestamp';
            console.log('Using tx.timestamp:', tx.timestamp, 'converted to:', timestamp);
        } else if (txData.timestamp) {
            // Handle timestamp format - check if it's already in milliseconds
            if (txData.timestamp > 1000000000000) {
                timestamp = new Date(txData.timestamp);
            } else {
                timestamp = new Date(txData.timestamp * 1000);
            }
            timestampSource = 'txData.timestamp';
            console.log('Using txData.timestamp:', txData.timestamp, 'converted to:', timestamp);
        } else {
            // For transactions without timestamp data, try to get current network info
            // to estimate a reasonable time rather than using epoch or current time
            try {
                console.log('No timestamp in transaction, getting network info for estimation...');
                const networkInfo = await xswdCall('DERO.GetInfo');
                if (networkInfo && networkInfo.height > 0) {
                    // Get the transaction's specific block timestamp
                    const txBlock = await xswdCall('DERO.GetBlock', { height: tx.block_height });
                    if (txBlock && txBlock.block_header && txBlock.block_header.timestamp) {
                        // Handle timestamp format - check if it's already in milliseconds
                        let blockTimestamp = txBlock.block_header.timestamp;
                        console.log('Raw block timestamp:', blockTimestamp);
                        
                        if (blockTimestamp > 1000000000000) {
                            // Already in milliseconds
                            timestamp = new Date(blockTimestamp);
                        } else {
                            // In seconds, convert to milliseconds
                            timestamp = new Date(blockTimestamp * 1000);
                        }
                        timestampSource = 'network_estimate';
                        console.log('Using latest block timestamp as estimate:', blockTimestamp, 'converted to:', timestamp);
                    } else {
                        timestamp = new Date();
                        timestampSource = 'current_time';
                        console.log('Using current time as final fallback');
                    }
                } else {
                    timestamp = new Date();
                    timestampSource = 'current_time';
                    console.log('Network info unavailable, using current time');
                }
            } catch (error) {
                timestamp = new Date();
                timestampSource = 'error_fallback';
                console.log('Network lookup failed, using current time');
            }
        }
        
        console.log('Final timestamp source:', timestampSource, 'timestamp:', timestamp);

        const age = this.formatAge(Date.now() - timestamp.getTime());
        const actualSize = txHex ? txHex.length / 2 : 0;
        const ringSize = this.calculateRingSize(txData);
        const txType = this.determineTxType(txData, ringSize);
        
        // Add debug summary for understanding the transaction
        console.log('Transaction Summary:', {
            txHash: txHash,
            block_height: tx.block_height,
            in_pool: tx.in_pool,
            has_json_data: !!(tx.as_json && tx.as_json.length > 0),
            has_hex_data: !!(txHex && txHex.length > 0),
            timestamp_source: timestampSource,
            tx_type: txType,
            ring_size: ringSize
        });
        
        return this.renderTransactionDetails(txHash, tx, txData, timestamp, age, actualSize, ringSize, txType);
    } catch (error) {
        console.error('Transaction rendering failed:', error);
        return this.renderTransactionError(txHash, error);
    }
},

renderTransactionNotFound(txHash) {
    return `<div class="enhanced-card">
        <div class="card-header">
            <h2 style="color: #52c8db; font-size: 1.6rem; font-weight: 700; margin: 0;">Transaction Not Found</h2>
        </div>
        <div class="card-content">
            <div style="background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.3); border-radius: 8px; padding: 2rem; text-align: center; border-left: 4px solid #ef4444;">
                <div style="color: #ef4444; font-size: 1.3rem; font-weight: 700; margin-bottom: 1rem;">Transaction Not Found</div>
                <div style="color: #b3b3b3; font-size: 0.9rem; margin-bottom: 1.5rem;">No transaction found with hash: <code style="color: #ef4444; background: rgba(0,0,0,0.2); padding: 0.2rem 0.5rem; border-radius: 4px;">${txHash}</code></div>
                <button onclick="window.location.hash='transactions'" style="background: rgba(82,200,219,0.1); border: 1px solid #52c8db; color: #52c8db; padding: 0.75rem 1.5rem; border-radius: 6px; cursor: pointer; font-weight: 500; transition: all 0.2s ease;">← Back to Transactions</button>
            </div>
        </div>
    </div>`;
},

renderTransactionError(txHash, error) {
    return `<div class="enhanced-card">
        <div class="card-header">
            <h2 style="color: #52c8db; font-size: 1.6rem; font-weight: 700; margin: 0;">Error Loading Transaction</h2>
        </div>
        <div class="card-content">
            <div style="background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.3); border-radius: 8px; padding: 2rem; text-align: center; border-left: 4px solid #ef4444;">
                <div style="color: #ef4444; font-size: 1.3rem; font-weight: 700; margin-bottom: 1rem;">Loading Error</div>
                <div style="color: #b3b3b3; font-size: 0.9rem; margin-bottom: 1.5rem;">Failed to load transaction: ${error.message}</div>
                <div style="display: flex; gap: 1rem; justify-content: center; flex-wrap: wrap;">
                    <button onclick="window.location.hash='transactions'" style="background: rgba(82,200,219,0.1); border: 1px solid #52c8db; color: #52c8db; padding: 0.75rem 1.5rem; border-radius: 6px; cursor: pointer; font-weight: 500; transition: all 0.2s ease;">← Back to Transactions</button>
                    <button onclick="window.location.reload()" style="background: rgba(239,68,68,0.1); border: 1px solid #ef4444; color: #ef4444; padding: 0.75rem 1.5rem; border-radius: 6px; cursor: pointer; font-weight: 500; transition: all 0.2s ease;">🔄 Retry</button>
                </div>
            </div>
        </div>
    </div>`;
},

renderTransactionDetails(txHash, tx, txData, timestamp, age, actualSize, ringSize, txType) {
    const header = this.renderTransactionHeader(txHash, age, txType);
    const stats = this.renderTransactionStats(tx, actualSize, ringSize);
    const details = this.renderTransactionDetailsSections(txHash, tx, txData, timestamp);
    const inputs = this.renderTransactionInputs(txData);
    const outputs = this.renderTransactionOutputs(txData);
    
    return `<div class="enhanced-card">
        <div class="card-header">
            <div style="display: flex; align-items: center; gap: 1rem;">
                <button onclick="window.location.hash='transactions'" style="background: rgba(82,200,219,0.1); border: 1px solid #52c8db; color: #52c8db; padding: 0.5rem 1rem; border-radius: 6px; cursor: pointer; transition: all 0.2s ease; font-weight: 500;">← Back to Transactions</button>
                <span style="color: #888;">|</span>
                <span style="color: #52c8db; font-weight: 500;">Transaction Explorer</span>
            </div>
            <div class="actions">
                <button onclick="navigator.clipboard.writeText('${txHash}')" style="background: rgba(82,200,219,0.1); border: 1px solid #52c8db; color: #52c8db; padding: 0.5rem 1rem; border-radius: 6px; cursor: pointer; transition: all 0.2s ease; font-weight: 500;" title="Copy Hash">Copy</button>
                <button onclick="window.location.reload()" style="background: rgba(82,200,219,0.1); border: 1px solid #52c8db; color: #52c8db; padding: 0.5rem 1rem; border-radius: 6px; cursor: pointer; transition: all 0.2s ease; font-weight: 500;">Refresh</button>
            </div>
        </div>
        <div class="card-content">
            ${header}
            ${stats}
            ${details}
            ${inputs}
            ${outputs}
        </div>
    </div>`;
},

renderTransactionHeader(txHash, age, txType) {
    return `<div style="margin-bottom: 2rem;">
        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 1.5rem; flex-wrap: wrap; gap: 1rem;">
            <div>
                <h2 style="color: #52c8db; margin: 0; font-size: 1.6rem; font-weight: 700;">Transaction Details</h2>
                <div style="color: #b3b3b3; margin-top: 0.5rem; font-size: 0.9rem;">${age}</div>
            </div>
            <div style="padding: 0.5rem 1rem; background: rgba(82,200,219,0.15); color: #52c8db; border-radius: 16px; font-size: 0.9rem; font-weight: 600; border: 1px solid rgba(82,200,219,0.3);">
                ${txType}
            </div>
        </div>
        
        <div style="margin-bottom: 2rem;">
            <h3 style="color: #52c8db; margin-bottom: 1rem; font-size: 1.2rem; font-weight: 600;">Transaction Hash</h3>
            <div style="background: rgba(0,0,0,0.2); border: 1px solid rgba(82,200,219,0.3); padding: 1rem; border-radius: 8px; font-family: monospace; font-size: 0.9rem; word-break: break-all; color: #b959b6;">${txHash}</div>
        </div>
    </div>`;
},

renderTransactionStats(tx, actualSize, ringSize) {
    const ringColor = this.getRingColor(ringSize);
    const ringBorderColor = this.getRingBorderColor(ringSize);
    
    return `<div class="stats-grid" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 1.5rem; margin-bottom: 2rem;">
        <div class="stat-card" style="background: rgba(0,0,0,0.2); border: 1px solid rgba(82,200,219,0.3); padding: 1.5rem; border-radius: 8px; text-align: center; transition: all 0.2s ease;">
            <div style="color: #52c8db; font-size: 1.8rem; font-weight: 700; margin-bottom: 0.5rem;">${tx.block_height || 'Pending'}</div>
            <div style="color: #b3b3b3; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.5px;">Block Height</div>
        </div>
        <div class="stat-card" style="background: rgba(0,0,0,0.2); border: 1px solid rgba(251,191,36,0.3); padding: 1.5rem; border-radius: 8px; text-align: center; transition: all 0.2s ease;">
            <div style="color: #fbbf24; font-size: 1.8rem; font-weight: 700; margin-bottom: 0.5rem;">${((tx.fee || 0) / 100000).toFixed(5)} DERO</div>
            <div style="color: #b3b3b3; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.5px;">Fee</div>
        </div>
        <div class="stat-card" style="background: rgba(0,0,0,0.2); border: 1px solid rgba(74,222,128,0.3); padding: 1.5rem; border-radius: 8px; text-align: center; transition: all 0.2s ease;">
            <div style="color: #4ade80; font-size: 1.8rem; font-weight: 700; margin-bottom: 0.5rem;">${actualSize.toLocaleString()} bytes</div>
            <div style="color: #b3b3b3; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.5px;">Size</div>
        </div>
        <div class="stat-card" style="background: rgba(0,0,0,0.2); border: 1px solid ${ringBorderColor}; padding: 1.5rem; border-radius: 8px; text-align: center; transition: all 0.2s ease;">
            <div style="color: ${ringColor}; font-size: 1.8rem; font-weight: 700; margin-bottom: 0.5rem;">${ringSize}</div>
            <div style="color: #b3b3b3; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.5px;">Ring Size</div>
        </div>
    </div>`;
},

renderTransactionDetailsSections(txHash, tx, txData, timestamp) {
    console.log('Rendering transaction details with timestamp:', timestamp);
    
    // Extract additional transaction information
    const txSize = tx.size || txData.size || 0;
    const txVersion = txData.version || tx.version || '1';
    const unlockTime = txData.unlock_time || tx.unlock_time || 0;
    const extra = txData.extra || tx.extra || [];
    const paymentId = this.extractPaymentId(extra);
    const mixin = txData.vin && txData.vin[0] && txData.vin[0].key ? 
                  (txData.vin[0].key.key_offsets ? txData.vin[0].key.key_offsets.length - 1 : 0) : 0;
    
    // Special handling for transactions with limited data
    const hasLimitedData = !tx.as_json || tx.as_json.length === 0;
    const specialNote = hasLimitedData ? 
        '<div style="background: rgba(82,200,219,0.1); border: 1px solid rgba(82,200,219,0.3); border-radius: 8px; padding: 1rem; margin-bottom: 1.5rem; border-left: 4px solid #52c8db;"><div style="color: #52c8db; font-weight: 600; margin-bottom: 0.5rem;">Limited Transaction Data</div><div style="color: #b3b3b3; font-size: 0.9rem;">This transaction has minimal metadata available. This is normal for certain types of transactions or TestNet/Simulator environments.</div></div>' : 
        '';
    
    return `<div style="background: rgba(0,0,0,0.2); border: 1px solid rgba(82,200,219,0.3); padding: 1.5rem; border-radius: 8px; margin-bottom: 2rem;">
        <h3 style="color: #52c8db; margin: 0 0 1.5rem 0; font-size: 1.2rem; font-weight: 600;">Transaction Details</h3>
        ${specialNote}
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 1.5rem;">
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Timestamp</div>
                <div style="color: #fff; font-weight: 500;">${timestamp.toLocaleString()}</div>
                <div style="color: #888; font-size: 0.8rem; margin-top: 0.25rem;">${this.formatAge(Date.now() - timestamp.getTime())}</div>
            </div>
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Block Height</div>
                <div style="color: #fff; font-weight: 500;">${tx.block_height || 'Pending'}</div>
            </div>
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Confirmations</div>
                <div style="color: #fff; font-weight: 500;">${tx.confirmations || 0}</div>
            </div>
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">In Pool</div>
                <div style="color: ${tx.in_pool ? '#fbbf24' : '#4ade80'}; font-weight: 600;">${tx.in_pool ? 'Yes' : 'No'}</div>
            </div>
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Transaction Size</div>
                <div style="color: #fff; font-weight: 500;">${txSize ? `${txSize.toLocaleString()} bytes` : 'N/A'}</div>
            </div>
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Version</div>
                <div style="color: #fff; font-weight: 500;">${txVersion}</div>
            </div>
            ${unlockTime > 0 ? `
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Unlock Time</div>
                <div style="color: #fbbf24; font-weight: 500;">${unlockTime}</div>
            </div>
            ` : ''}
            ${paymentId ? `
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Payment ID</div>
                <div style="color: #b959b6; font-weight: 500; font-family: monospace; font-size: 0.85rem; word-break: break-all;">${paymentId}</div>
            </div>
            ` : ''}
            ${mixin > 0 ? `
            <div>
                <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.5px;">Mixin</div>
                <div style="color: #4ade80; font-weight: 500;">${mixin}</div>
            </div>
            ` : ''}
        </div>
    </div>`;
},

renderTransactionInputs(txData) {
    console.log('Rendering inputs for txData:', txData);
    let inputsHtml = '';
    
    if (txData.vin && txData.vin.length > 0) {
        inputsHtml = txData.vin.map((input, index) => {
            const keyImage = input.k_image || input.key?.k_image || 'N/A';
            const amount = input.amount || 'Hidden (Ring CT)';
            const keyOffsets = input.key?.key_offsets || [];
            const ringSize = keyOffsets.length || 0;
            
            return `
            <div style="padding: 1rem 0; border-bottom: 1px solid rgba(255,255,255,0.1); last-child:border-bottom: none;">
                <div style="color: #52c8db; font-weight: 600; margin-bottom: 0.5rem;">Input ${index + 1}</div>
                <div style="margin-bottom: 0.5rem;">
                    <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.25rem;">Key Image:</div>
                    <div style="font-family: monospace; color: #b959b6; font-size: 0.85rem; word-break: break-all;">${keyImage}</div>
                </div>
                ${amount !== 'Hidden (Ring CT)' ? `
                <div style="margin-bottom: 0.5rem;">
                    <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.25rem;">Amount:</div>
                    <div style="color: #4ade80; font-weight: 500;">${(amount / 100000).toFixed(5)} DERO</div>
                </div>
                ` : `
                <div style="margin-bottom: 0.5rem;">
                    <div style="color: #888; font-size: 0.8rem;">Amount: Hidden (Ring CT)</div>
                </div>
                `}
                ${ringSize > 0 ? `
                <div>
                    <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.25rem;">Ring Size:</div>
                    <div style="color: #fbbf24; font-weight: 500;">${ringSize}</div>
                </div>
                ` : ''}
            </div>
            `;
        }).join('');
    } else {
        inputsHtml = '<div style="padding: 2rem; text-align: center; color: #b3b3b3;"><div style="color: #fbbf24; font-size: 1.1rem; margin-bottom: 0.5rem;">Coinbase Transaction</div><div>This transaction creates new DERO from mining rewards</div></div>';
    }
    
    return `<div style="background: rgba(0,0,0,0.2); border: 1px solid rgba(82,200,219,0.3); padding: 1.5rem; border-radius: 8px; margin-bottom: 2rem;">
        <h3 style="color: #52c8db; margin: 0 0 1.5rem 0; font-size: 1.2rem; font-weight: 600;">Inputs (${txData.vin ? txData.vin.length : 0})</h3>
        <div style="max-height: 300px; overflow-y: auto;">
            ${inputsHtml}
        </div>
    </div>`;
},

renderTransactionOutputs(txData) {
    console.log('Rendering outputs for txData:', txData);
    let outputsHtml = '';
    
    if (txData.vout && txData.vout.length > 0) {
        outputsHtml = txData.vout.map((output, index) => {
            const targetKey = output.target ? output.target.key : 'Hidden (Ring CT)';
            const amount = output.amount || 0;
            const outputType = output.amount ? 'Transparent' : 'Ring CT';
            
            return `
            <div style="padding: 1rem 0; border-bottom: 1px solid rgba(255,255,255,0.1); last-child:border-bottom: none;">
                <div style="color: #52c8db; font-weight: 600; margin-bottom: 0.5rem;">Output ${index + 1} (${outputType})</div>
                <div style="margin-bottom: 0.5rem;">
                    <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.25rem;">Target Key:</div>
                    <div style="font-family: monospace; color: #b959b6; font-size: 0.85rem; word-break: break-all;">${targetKey}</div>
                </div>
                ${amount > 0 ? `
                <div>
                    <div style="color: #b3b3b3; font-size: 0.8rem; margin-bottom: 0.25rem;">Amount:</div>
                    <div style="color: #4ade80; font-weight: 500; font-size: 1.1rem;">${(amount / 100000).toFixed(5)} DERO</div>
                </div>
                ` : `
                <div>
                    <div style="color: #888; font-size: 0.8rem;">Amount: Hidden (Ring CT Privacy)</div>
                </div>
                `}
            </div>
            `;
        }).join('');
    } else {
        outputsHtml = '<div style="padding: 2rem; text-align: center; color: #b3b3b3;"><div style="color: #888; font-size: 1.1rem; margin-bottom: 0.5rem;">Ring CT Privacy</div><div>Transaction outputs are hidden for privacy</div></div>';
    }
    
    return `<div style="background: rgba(0,0,0,0.2); border: 1px solid rgba(82,200,219,0.3); padding: 1.5rem; border-radius: 8px;">
        <h3 style="color: #52c8db; margin: 0 0 1.5rem 0; font-size: 1.2rem; font-weight: 600;">Outputs (${txData.vout ? txData.vout.length : 0})</h3>
        <div style="max-height: 300px; overflow-y: auto;">
            ${outputsHtml}
        </div>
    </div>`;
},

calculateRingSize(txData) {
    if (!txData || !txData.vin || txData.vin.length === 0) return 'Coinbase';
    
    const vin = txData.vin[0];
    if (vin && vin.key && vin.key.key_offsets) {
        return vin.key.key_offsets.length;
    } else if (vin && vin.key && vin.key.k_image) {
        return 1;
    } else if (txData.rct_signatures && txData.rct_signatures.MGs && txData.rct_signatures.MGs.length > 0) {
        const mg = txData.rct_signatures.MGs[0];
        return mg.ss ? mg.ss.length : mg.cc ? mg.cc.length : txData.vin.length;
    }
    
    return txData.vin.length;
},

determineTxType(txData, ringSize) {
    if (ringSize === 'Coinbase') return 'Coinbase';
    if (txData.scdata) return 'Smart Contract';
    return 'Transfer';
},

getRingColor(ringSize) {
    if (ringSize === 'Coinbase') return '#fbbf24';
    if (typeof ringSize === 'number') {
        if (ringSize >= 16) return '#4ade80';
        if (ringSize >= 8) return '#52c8db';
        if (ringSize >= 2) return '#fbbf24';
        return '#ef4444';
    }
    return '#888';
},

getRingBorderColor(ringSize) {
    if (ringSize === 'Coinbase') return 'rgba(251,191,36,0.3)';
    if (typeof ringSize === 'number') {
        if (ringSize >= 16) return 'rgba(74,222,128,0.3)';
        if (ringSize >= 8) return 'rgba(82,200,219,0.3)';
        if (ringSize >= 2) return 'rgba(251,191,36,0.3)';
        return 'rgba(239,68,68,0.3)';
    }
    return 'rgba(136,136,136,0.3)';
},

formatAge(milliseconds) {
    if (milliseconds < 0) return 'Future';
    
    const seconds = Math.floor(milliseconds / 1000);
    if (seconds < 60) return `${seconds} seconds ago`;
    
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes} minutes ago`;
    
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hours ago`;
    
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days} days ago`;
    
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} months ago`;
    
    const years = Math.floor(months / 12);
    return `${years} years ago`;
},

// Helper function to extract payment ID from transaction extra field
extractPaymentId(extra) {
    if (!extra || !Array.isArray(extra)) return null;
    
    // Look for payment ID in extra field (usually starts with specific tags)
    for (let i = 0; i < extra.length; i++) {
        const item = extra[i];
        if (typeof item === 'object' && item.tag) {
            // Payment ID tag is usually 1 or 2
            if (item.tag === 1 || item.tag === 2) {
                return item.data || item.value;
            }
        }
    }
    
    // Alternative: look for hex strings in extra that might be payment IDs
    const extraStr = JSON.stringify(extra);
    const paymentIdMatch = extraStr.match(/[0-9a-fA-F]{16,64}/);
    return paymentIdMatch ? paymentIdMatch[0] : null;
}
})

